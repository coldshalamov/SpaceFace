// Instant crafting must refuse BEFORE consuming inputs when the finished
// commodity cannot fit the ACTUAL slot bag — not only when the packed
// hypothetical contents overflow. Fragmentation reachable through ordinary
// bag play (split a stack, leaving two partial stacks of one commodity)
// makes the packed count smaller than the real slot list: the packed gate
// passes, removal frees no slot, and the grant then fails. Before the fix
// that path ate the inputs and granted nothing.
import test from 'node:test';
import assert from 'node:assert/strict';

import { crafting } from '../src/systems/crafting.js';
import { addCargo, splitCargoStack } from '../src/systems/cargo.js';
import { BLUEPRINT_BY_ID } from '../src/data/blueprints.js';

function boot() {
  const toasts = [];
  const state = {
    player: {
      cargo: { items: {}, usedVolume: 0, usedMass: 0, capVolume: 4, capMass: 4 },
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

// Canonical projected recipe (see crafting-cargo-full-grant.test.mjs): 2 iron -> 1 refined.
const bp = BLUEPRINT_BY_ID.get('bp_refine_metals');
assert.deepEqual(bp.inputs, { cmdty_ore_iron: 2 }, 'fixture pins the canonical refined-metals bill');
assert.equal(bp.outputs.id, 'cmdty_refined_metals');
assert.equal(crafting.buildTime(bp), 0, 'fixture recipe is instant');

function fragmentedHold(state, fillerCount) {
  addCargo(state, 'cmdty_ore_iron', 12); // one stack of 12
  assert.equal(splitCargoStack(state, 0, 6), 6, 'ordinary bag split: iron now rides as two stacks of 6');
  const fillers = ['cmdty_silicate', 'cmdty_polymers', 'cmdty_alloys', 'cmdty_ore_copper', 'cmdty_crystal_silica', 'cmdty_microchips'];
  for (const id of fillers.slice(0, fillerCount)) addCargo(state, id, 20);
}

test('fragmented full hold: packed gate passes but no actual slot fits — refusal costs nothing', () => {
  const { state, inst, toasts } = boot();
  fragmentedHold(state, 6); // 2 iron stacks + 6 filler stacks = 8 slots (the minimum bag)
  assert.equal(state.player.cargo.slotCount, 8);
  assert.equal(state.player.cargo.slots.length, 8, 'fixture fills every actual slot');
  // Packed post-swap fits exactly: iron 10 packs to 1, six fillers, 1 refined = 8.
  // Removing 2 iron leaves both iron stacks partial, so no slot frees for the output.

  assert.equal(inst.build('bp_refine_metals', 'station_helios'), false, 'instant build refuses instead of eating inputs');
  assert.equal(state.player.cargo.items.cmdty_ore_iron, 12, 'iron untouched by the refusal');
  assert.equal(state.player.cargo.items.cmdty_refined_metals, undefined, 'nothing granted');
  assert.equal(state.player.cargo.slots.length, 8, 'slot bag unchanged');
  assert.ok(toasts.some((row) => /cannot take the finished goods/i.test(row.text)), 'refusal names the blocker');
});

test('fragmented hold with one free slot: the same instant build still succeeds', () => {
  const { state, inst } = boot();
  fragmentedHold(state, 5); // 7 of 8 slots used
  assert.equal(state.player.cargo.slots.length, 7);

  assert.equal(inst.build('bp_refine_metals', 'station_helios'), true, 'success path preserved');
  assert.equal(state.player.cargo.items.cmdty_ore_iron, 10);
  assert.equal(state.player.cargo.items.cmdty_refined_metals, 1);
});
