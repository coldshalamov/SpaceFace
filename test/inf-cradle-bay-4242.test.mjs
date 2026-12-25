// Seed 4242 — a cradle that cannot fit the core keeps the body and the unpaid units.
import test from 'node:test';
import assert from 'node:assert/strict';

import { salvage } from '../src/systems/salvage.js';
import { addSalvage, salvageBaySlotCount, unitsPerSlotFor } from '../src/systems/cargo.js';

// The bay fills by slots since 7592bb895f (CARGO-BUILD-1 slot bag); [FND tests updated in 06c3d361b2].
// harness(freeUnits) fills every slot but that many electronics units.
function harness(freeUnits) {
  const log = [];
  const state = {
    simTime: 90,
    tick: 5400,
    mode: 'flight',
    meta: { seed: 4242 },
    world: { currentSectorId: 'sector_ceres_belt' },
    player: {
      credits: 0,
      cargo: { capVolume: 20, usedVolume: 0, items: {} },
      salvageBay: { items: {}, usedVolume: 0, slots: [], slotCount: 0 },
    },
  };
  const cap = salvageBaySlotCount(state) * unitsPerSlotFor(state, 'cmdty_salvage_electronics');
  assert.equal(addSalvage(state, 'cmdty_salvage_electronics', cap - freeUnits), cap - freeUnits);
  const sys = Object.create(salvage);
  sys.state = state;
  sys.bus = { emit(name, payload) { log.push({ name, payload }); } };
  return { state, sys, log, cap };
}

test('a full bay keeps the core and the units the cradle could not take, seed 4242', () => {
  const { state, sys, log, cap } = harness(0);
  const core = { id: 'core-1', alive: true, pos: { x: 0, z: 0 } };
  const pocket = {
    id: 'pocket-full',
    cradleId: 'cradle-1',
    commodityId: 'cmdty_salvage_electronics',
    poolQty: 5,
    integrity: 1,
    phase: 'free',
  };
  sys._deliverSortPocket(pocket, core, { id: 'cradle-1' }, state);
  assert.equal(core.alive, true);
  assert.equal(pocket.phase, 'free');
  assert.equal(pocket.poolQty, 5);
  assert.equal(pocket.integrity, 1);
  assert.equal(state.player.salvageBay.items.cmdty_salvage_electronics, cap);
  const toast = log.find((event) => event.name === 'toast');
  assert.equal(toast.payload.text, 'Cradle held the core — no room in the bay. 5 units stay on the core.');
  assert.equal(log.some((event) => event.name === 'salvage:sortDelivered'), false);

  const spoken = log.length;
  sys._deliverSortPocket(pocket, core, { id: 'cradle-1' }, state);
  assert.equal(log.length, spoken);
  assert.equal(core.alive, true);
  assert.equal(pocket.poolQty, 5);
});

test('a short bay keeps the overflow on the live core until there is room, seed 4242', () => {
  // One free slot-unit: the bay takes 1 of the 5 and the rest stay on the core.
  const { state, sys, log, cap } = harness(1);
  const core = { id: 'core-2', alive: true, pos: { x: 0, z: 0 } };
  const pocket = {
    id: 'pocket-part',
    cradleId: 'cradle-1',
    commodityId: 'cmdty_salvage_electronics',
    poolQty: 5,
    integrity: 1,
    phase: 'free',
  };
  sys._deliverSortPocket(pocket, core, { id: 'cradle-1' }, state);
  assert.equal(state.player.salvageBay.items.cmdty_salvage_electronics, cap);
  assert.equal(core.alive, true);
  assert.equal(pocket.phase, 'free');
  assert.equal(pocket.poolQty, 4);
  assert.equal(pocket.integrity, 1);
  const toast = log.find((event) => event.name === 'toast');
  assert.match(
    toast.payload.text,
    /^Cradle held the core — the bay took 1 units? and 4 units are still on it\.$/,
  );

  state.player.salvageBay.items = {};
  state.player.salvageBay.slots = [];
  state.player.salvageBay.usedVolume = 0;
  sys._deliverSortPocket(pocket, core, { id: 'cradle-1' }, state);
  assert.equal(core.alive, false);
  assert.equal(pocket.phase, 'delivered');
  assert.equal(state.player.salvageBay.items.cmdty_salvage_electronics, 4);
  assert.equal(log.filter((event) => event.name === 'salvage:sortDelivered').length, 1);
});
