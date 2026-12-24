// CONTENT-HULL-VERBS-DROP — the Pelican's jettison tap drops one full pod (one hold
// slot of the commodity); every other hull's tap drops one unit. The modified edge
// (jettisonLotAll) still dumps the whole lot on any hull. Built like
// test/batch3-econ-workflows.test.mjs 'flight dump retains the entire lot...'.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { cargo, addCargo } from '../src/systems/cargo.js';
import { SHIP_BY_ID } from '../src/data/ships.js';

const ORE = 'cmdty_ore_iron'; // stack 20: one slot holds 20 units

function boot(signature) {
  const state = createGameState(47);
  state.mode = 'flight'; state.simTime = 40; state.playerId = 1;
  state.player.cargo = { items: {}, usedVolume: 0, usedMass: 0, capVolume: 100, capMass: 100 };
  state.world.currentSectorId = 'sector_helios_prime';
  const player = {
    id: 1, type: 'ship', alive: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, radius: 12,
    data: { derived: { signature } },
  };
  state.entities.set(1, player); state.entityList = [player];
  const bus = createBus();
  const hold = Object.create(cargo); hold.init({ state, bus, helpers: {} });
  const pods = [];
  hold.helpers.spawnEntity = spec => {
    const pod = { ...spec, id: 100 + pods.length, alive: true };
    state.entities.set(pod.id, pod); state.entityList.push(pod); pods.push(pod); return pod;
  };
  return { state, hold, pods };
}

test('the Pelican signature carries podDrop (the data half of the verb)', () => {
  assert.equal(SHIP_BY_ID.get('ship_pelican')?.signature?.podDrop, true);
  assert.notEqual(SHIP_BY_ID.get('ship_kestrel')?.signature?.podDrop, true);
});

test('Pelican tap drops one full pod: 30 aboard, one tap leaves 10 and spawns one pod of 20', () => {
  const { state, hold, pods } = boot(SHIP_BY_ID.get('ship_pelican').signature);
  addCargo(state, ORE, 30);
  state.input.actions = { jettisonLot: true };
  hold.update(1 / 60, state);
  assert.equal(state.player.cargo.items[ORE], 10, 'the hold keeps 10 after one Pelican tap');
  assert.equal(pods.length, 1, 'exactly one pod body spawns');
  assert.equal(pods[0].data.amount, 20, 'the pod holds one full slot');

  state.input.actions = { jettisonLot: true };
  hold.update(1 / 60, state);
  assert.equal(state.player.cargo.items[ORE] ?? 0, 0, 'a second tap drops the last 10');
  assert.equal(pods.length, 2, 'the second tap spawns a second pod');
  assert.equal(pods[1].data.amount, 10, 'the last partial slot drops as one pod');
});

test('a Hitch tap drops one unit, not a pod', () => {
  const { state, hold, pods } = boot(SHIP_BY_ID.get('ship_kestrel').signature);
  addCargo(state, ORE, 30);
  state.input.actions = { jettisonLot: true };
  hold.update(1 / 60, state);
  assert.equal(state.player.cargo.items[ORE], 29, 'the Hitch tap releases a single unit');
  assert.equal(pods.length, 1);
  assert.equal(pods[0].data.amount, 1);
});
