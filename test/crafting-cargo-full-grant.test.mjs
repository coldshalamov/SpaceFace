import test from 'node:test';
import assert from 'node:assert/strict';

import { crafting } from '../src/systems/crafting.js';
import { addCargo, removeCargo } from '../src/systems/cargo.js';

function boot(capVolume = 40) {
  const toasts = [];
  const state = {
    player: {
      cargo: { items: {}, usedVolume: 0, usedMass: 0, capVolume, capMass: capVolume },
      researchedNodes: [],
      moduleInventory: [],
    },
    crafting: { queues: {} },
    ui: { dockedStationId: 'station_helios' },
  };
  const inst = Object.create(crafting);
  inst.init({
    state,
    bus: { emit(name, payload) { if (name === 'toast') toasts.push(payload); } },
    registry: { get() { return null; } },
  });
  return { state, inst, toasts };
}

test('queued commodity grant waits instead of destroying the product into a full hold', () => {
  const { state, inst } = boot(2);
  // Admission is by slot, not volume: even this 2-volume hull carries the 8-slot minimum,
  // so 160 silicate (8 stacks of 20) is what actually fills the hold.
  addCargo(state, 'cmdty_silicate', 160);
  assert.equal(state.player.cargo.slotCount, 8, 'small hold still gets the 8-slot minimum');
  assert.equal(state.player.cargo.slots.length, 8, 'fixture fills every slot');
  state.crafting.queues.station_helios = {
    bpId: 'bp_refine_metals',
    elapsed: 1,
    total: 1,
    done: false,
    stationId: 'station_helios',
  };

  inst.update(0.1, state);
  assert.ok(state.crafting.queues.station_helios, 'job stays queued while the hold is full');
  assert.equal(state.player.cargo.items.cmdty_refined_metals, undefined);
  assert.equal(state.player.cargo.items.cmdty_silicate, 160);

  assert.equal(removeCargo(state, 'cmdty_silicate', 160), 160, 'hold clears through the cargo owner');
  inst.update(0.1, state);
  assert.equal(state.crafting.queues.station_helios, null);
  assert.equal(state.player.cargo.items.cmdty_refined_metals, 2);
});

test('instant refine refuses when the finished goods cannot fit after the swap', () => {
  const { state, inst, toasts } = boot(4);
  // 8 slots under slot law: iron 140 fills 7 and titanium 20 fills the last. The eaten inputs
  // free no slot, so the packed post-swap contents are 7 + 1 + 1 refined = 9 slots.
  addCargo(state, 'cmdty_ore_iron', 140);
  addCargo(state, 'cmdty_ore_titanium', 20);
  assert.equal(state.player.cargo.slots.length, 8, 'fixture fills every slot');
  assert.equal(inst.build('bp_refine_metals', 'station_helios'), false);
  assert.equal(state.player.cargo.items.cmdty_ore_iron, 140);
  assert.equal(state.player.cargo.items.cmdty_ore_titanium, 20);
  assert.ok(toasts.some((row) => /cannot take the finished goods/i.test(row.text)));
});
