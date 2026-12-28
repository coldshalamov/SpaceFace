// CARGO-BAG-UI: the bag's read model — square slots four across, counts and partial fills,
// Bulky / illegal / over-capacity marks, separate stores — and the gestures speak only owner intents.
import test from 'node:test';
import assert from 'node:assert/strict';
import { bagModel, bagItemName, BAG_TABS, createCargoBag } from '../src/ui/cargoBag.js';
import { installDom } from './helpers/hud-fake-dom.mjs';
import { resolveEntity } from '../src/ui/entityResolver.js';

function stateWith(slots, slotCount = 8, extra = {}) {
  const items = {};
  for (const s of slots) items[s.commodityId] = (items[s.commodityId] || 0) + s.qty;
  return {
    player: { cargo: { slots, slotCount, items, capVolume: slotCount * 20 }, moduleInventory: extra.gear || [] },
    missions: { active: [] },
    entities: new Map(),
  };
}

test('the commodity dossier agrees with the manifest about what occupies a cargo slot', () => {
  const facts = id => resolveEntity(null, 'commodity:' + id).facts;
  for (const item of ['cmdty_impulse_charge', 'cmdty_munitions', 'cmdty_dmc_black_box', 'cmdty_filament_sample']) {
    assert.ok(facts(item).some(({ k, v }) => k === 'Ship stores' && v === 'No cargo space needed'), item);
    assert.ok(!facts(item).some(({ k }) => k === 'Hold cost'), item);
  }
  assert.match(facts('cmdty_ore_iron').find(({ k }) => k === 'Hold cost').v, /vol .* mass per unit/);
});

test('ship stores and spares are separate from removable freight', () => {
  assert.deepEqual(BAG_TABS.map((t) => t.label), ['Cargo', 'Stores', 'Spares', 'Salvage']);
  const state = stateWith([{ commodityId: 'cmdty_ore_iron', qty: 20 }], 1);
  Object.assign(state.player.cargo.items, { cmdty_impulse_charge: 2, cmdty_unclassified_composite: 1 });
  const stores = bagModel(state, 'stores');
  assert.equal(stores.droppable, false);
  assert.equal(stores.overCapacity, false);
  assert.equal(stores.slots[0].cap, 10);
  assert.equal(stores.slots[0].bulky, false);
  assert.equal(stores.slots[1].cap, Infinity);
  assert.equal(bagModel(state).used, 1);
});

test('the flight manifest separates rack counts and station fittings, clearing stale details and actions', () => {
  const dom = installDom();
  const state = stateWith([{ commodityId: 'cmdty_ore_iron', qty: 14 }], 8, {
    gear: [{ defId: 'mod_shield_liner_s' }, { defId: 'mod_retired_part' }],
  });
  state.ui = {};
  const bag = createCargoBag({ root: dom.doc.body, state, bus: { emit() {} } });
  const part = name => bag.el.querySelector('.sf-bag__' + name);
  try {
    bag.open();
    assert.match(part('meta').textContent, /Freight slots 1 \/ 8/);
    bag.pick(0);
    assert.equal(part('card').hidden, false);
    bag.setTab('stores');
    assert.equal(part('card').hidden, true);
    assert.equal(part('actions').hidden, true);
    assert.equal(part('empty').hidden, false);
    Object.assign(state.player.cargo.items, { cmdty_impulse_charge: 2, cmdty_unclassified_composite: 1 });
    bag.refresh();
    assert.equal(part('empty').hidden, true);
    assert.match(part('meta').textContent, /No cargo space used/);
    assert.match(part('grid').textContent, /Impulse rack2\/10/);
    assert.match(part('grid').textContent, /×1/);
    bag.setTab('gear');
    assert.match(part('grid').textContent, /Shield slot · S/);
    assert.match(part('grid').textContent, /Retired Part/);
    assert.match(part('hint').textContent, /Shipyard/);
    part('close').click();
    assert.equal(state.ui.cargoPanelOpen, false);
  } finally {
    bag.destroy();
    dom.restore();
  }
});

test('a stack shows its count, its stack size and whether it is partial; empty slots stay slots', () => {
  const m = bagModel(stateWith([{ commodityId: 'cmdty_ore_iron', qty: 13 }, { commodityId: 'cmdty_ice_water', qty: 10 }], 8));
  assert.equal(m.slots.length, 8, 'the grid shows every slot the hull has');
  assert.equal(m.slots[0].qty, 13);
  assert.equal(m.slots[0].cap, 20);
  assert.equal(m.slots[1].cap, 10, 'water ice is bulky: ten to a slot');
  assert.equal(m.slots[1].bulky, true);
  assert.equal(m.slots[2], null);
  assert.equal(m.droppable, true);
  assert.equal(bagItemName(m.slots[0]), 'Iron Ore');
});

test('an over-capacity hold is flagged and its extra stacks are marked', () => {
  const slots = Array.from({ length: 10 }, () => ({ commodityId: 'cmdty_ore_iron', qty: 20 }));
  const m = bagModel(stateWith(slots, 8));
  assert.equal(m.overCapacity, true);
  assert.equal(m.slots[9].over, true);
  assert.equal(m.slots[7].over, false);
});

test('gear lists unfitted parts by name and cannot be dropped in space', () => {
  const m = bagModel(stateWith([], 8, { gear: [{ defId: 'mod_shield_booster_s', instanceId: 'a' }] }), 'gear');
  assert.equal(m.slots[0].name, 'Shield Booster S');
  assert.equal(m.droppable, false);
});
