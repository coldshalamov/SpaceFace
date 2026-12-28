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

// Runtime commodity recipes are the unified material recipes (BLUEPRINTS
// remaps definitions): bp_refine_metals eats 2 iron and grants 1 refined.
test('D1: consuming into a freed slot admits the instant build at the last free slot', () => {
  const { state, inst } = boot(4);
  addCargo(state, 'cmdty_ore_iron', 141); // 8 slots: 7 full stacks plus 1 unit
  assert.equal(state.player.cargo.slots.length, 8, 'fixture fills every slot');
  assert.equal(inst.build('bp_refine_metals', 'station_helios'), true, '139 iron packs to 7 slots, freeing room for the output');
  assert.equal(state.player.cargo.items.cmdty_ore_iron, 139);
  assert.equal(state.player.cargo.items.cmdty_refined_metals, 1);
  assert.equal(state.player.cargo.slots.length, 8);
});

test('D1: partial consumption keeps the last slot occupied and the refused build costs nothing', () => {
  const { state, inst } = boot(4);
  addCargo(state, 'cmdty_ore_iron', 140);
  addCargo(state, 'cmdty_silicate', 20); // filler last slot the recipe cannot eat
  assert.equal(state.player.cargo.slots.length, 8);
  assert.equal(inst.build('bp_refine_metals', 'station_helios'), false);
  assert.equal(state.player.cargo.items.cmdty_ore_iron, 140, 'iron untouched by the refusal');
  assert.equal(state.player.cargo.items.cmdty_silicate, 20, 'filler untouched by the refusal');
  assert.equal(state.player.cargo.items.cmdty_refined_metals, undefined);
  assert.equal(state.player.cargo.slots.length, 8);
});

test('D1: sealed contract inputs never feed the fabricator', () => {
  const { state, inst, toasts } = boot(40);
  state.missions = { active: [{
    id: 'sealed-iron', type: 'cargo_delivery', status: 'active', preloadedCargo: true,
    params: { cmdtyId: 'cmdty_ore_iron', qty: 140, sealedRemaining: 140, sealedDelivered: 0, sealAccounted: true },
  }] };
  state.story = { persistentCargo: [] };
  addCargo(state, 'cmdty_ore_iron', 140);
  assert.equal(inst.build('bp_refine_metals', 'station_helios'), false, 'no free iron means no build');
  assert.equal(state.player.cargo.items.cmdty_ore_iron, 140, 'sealed iron untouched');
  assert.equal(state.player.cargo.items.cmdty_refined_metals, undefined);
  assert.ok(toasts.length > 0, 'the refusal names the blocker');
});

function augmentFixture({ loosePod }) {
  const { state, inst, toasts } = boot(300);
  state.player.researchedNodes = ['tech_bulk_logistics'];
  state.player.ownedShips = [{
    defId: 'ship_kestrel',
    fittings: ['mod_cargo_pod_m'],
    fittedInstances: [{}],
  }];
  state.player.activeShipIndex = 0;
  if (loosePod) state.player.moduleInventory = [{ instanceId: 'loose-pod', defId: 'mod_cargo_pod_m' }];
  addCargo(state, 'cmdty_silicate', 260); // 13 slots
  addCargo(state, 'cmdty_comp_hullplate', 3);
  addCargo(state, 'cmdty_alloys', 2);
  addCargo(state, 'cmdty_polymers', 2); // 3 input slots: 16 packed of 16 with the pod fitted
  return { state, inst, toasts };
}

test('D1: eating the fitted cargo pod refuses when the hold would overflow, costing nothing', () => {
  const { state, inst, toasts } = augmentFixture({ loosePod: false });
  const before = JSON.stringify([state.player.cargo.items, state.player.ownedShips[0].fittings, state.player.moduleInventory]);
  assert.equal(inst.build('bp_aug_cargopod_m_to_l', 'station_helios'), false,
    'the post-consumption hold (12 slots) cannot carry the load the pod carried (13 after inputs)');
  assert.equal(JSON.stringify([state.player.cargo.items, state.player.ownedShips[0].fittings, state.player.moduleInventory]), before,
    'the reachable refusal consumes nothing');
  assert.ok(toasts.some((row) => /overflow the hold/i.test(row.text)), 'the refusal names the overflow');
});

test('D1: a loose pod copy is consumed instead of the fitted one and preserves the hold', () => {
  const { state, inst } = augmentFixture({ loosePod: true });
  assert.equal(inst.build('bp_aug_cargopod_m_to_l', 'station_helios'), true, 'loose source: no fitted-capacity loss, build queues');
  assert.deepEqual(state.player.ownedShips[0].fittings, ['mod_cargo_pod_m'], 'the fitted pod stays fitted');
  assert.equal(state.player.moduleInventory.some((row) => row.defId === 'mod_cargo_pod_m'), false, 'the loose copy went into the job');
  assert.ok(state.crafting.queues.station_helios, 'the timed augment queued after up-front consumption');
});
