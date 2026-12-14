// The bag's Salvage tab quotes what the dock actually pays (the 60% scrap rate cashInSalvage
// lands at docking), never a market ask; and loot that lands in the bay while the bag is open
// shows up through salvage:changed without reopening the panel. The Cargo tab keeps its market
// quote and origin line.
//
// Run: node --test test/cargo-bag-salvage-tab.test.mjs

import assert from 'node:assert/strict';
import test from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createSimulation } from '../src/core/sim.js';
import { physics } from '../src/core/physics.js';
import { world } from '../src/systems/world.js';
import { economy } from '../src/systems/economy.js';
import { cargo as cargoSystem, addCargo, addSalvage, salvageScrapValue } from '../src/systems/cargo.js';
import { createCargoBag, bagModel } from '../src/ui/cargoBag.js';
import { formatCount } from '../src/ui/numberFormat.js';
import { resolveCargoSellPrice } from '../src/ui/market/tradeLogic.js';
import { installDom } from './helpers/hud-fake-dom.mjs';

const ORE = 'cmdty_ore_iron';

// The same live route test/cargo-bag-jettison.test.mjs boots.
function boot() {
  const bus = createBus();
  const sim = createSimulation({ seed: 4242, bus, systems: [physics, world, cargoSystem, economy] });
  const { state } = sim;
  state.mode = 'flight';
  const worldSystem = sim.registry.get('world');
  worldSystem.newGame();
  const player = sim.spawn({
    type: 'ship', team: 0, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0,
    radius: 12, mass: 24, hull: 100, hullMax: 100, shield: 40, shieldMax: 40,
    armorFlat: 0, alive: true, collides: true, data: {},
  });
  state.playerId = player.id;
  worldSystem.enterSector('sector_ceres_belt');
  state.ui.docked = false;
  state.tick = 10;
  state.simTime = 10;
  return { sim, state, bus };
}

function mount() {
  const hosted = boot();
  const dom = installDom();
  const root = dom.doc.createElement('div');
  dom.doc.body.appendChild(root);
  const bag = createCargoBag({ root, state: hosted.state, bus: hosted.bus });
  bag.open();
  return { ...hosted, bag, dom, cardText: () => dom.doc.querySelector('.sf-bag__card').textContent };
}

const slotIndexFor = (state, tab, commodityId) =>
  bagModel(state, tab).slots.findIndex((s) => s && s.commodityId === commodityId);

test('the Salvage card quotes the dock scrap rate, with no market quote or origin line', () => {
  const t = mount();
  try {
    assert.ok(salvageScrapValue(t.state, ORE, 1) > 0, 'iron ore is legal and priced, so it scraps');
    assert.equal(addSalvage(t.state, ORE, 5), 5, 'the bay takes the whole scoop');
    t.bag.setTab('salvage');
    const index = slotIndexFor(t.state, 'salvage', ORE);
    assert.ok(index >= 0, 'the scooped ore is painted in the salvage grid');
    t.bag.pick(index);
    const text = t.cardText();
    const each = salvageScrapValue(t.state, ORE, 1);
    const stack = salvageScrapValue(t.state, ORE, 5);
    assert.ok(text.includes(`Iron Ore · 5`), `the title carries the stack; got: ${text}`);
    assert.ok(
      text.includes(`Dock pays ${formatCount(each, t.state)} cr each · ${formatCount(stack, t.state)} cr for this stack (scrap rate, paid when you dock)`),
      `the card quotes the dock's own number; got: ${text}`,
    );
    assert.ok(!text.includes('Best price you know'), 'the bay is never sold at market, so no best-price intel');
    assert.ok(!text.includes('Mined or found'), 'no origin line for salvage');
    assert.ok(!text.includes('Bought for about'), 'no purchase origin line for salvage');
  } finally { t.dom.restore(); }
});

test('loot scooped while the bag is open on Salvage appears without reopening it', () => {
  const t = mount();
  try {
    assert.equal(addSalvage(t.state, ORE, 5), 5);
    t.bag.setTab('salvage');
    const index = slotIndexFor(t.state, 'salvage', ORE);
    assert.ok(index >= 0);
    t.bag.pick(index);
    assert.ok(t.cardText().includes('Iron Ore · 5'));
    // The real pickup path: the cargo owner emits salvage:changed and the open bag re-renders.
    assert.equal(addSalvage(t.state, ORE, 2), 2, 'the second scoop lands in the same open bay');
    const text = t.cardText();
    assert.ok(text.includes('Iron Ore · 7'), `the card shows the new total without a reopen; got: ${text}`);
    const stack = salvageScrapValue(t.state, ORE, 7);
    assert.ok(
      text.includes(`${formatCount(stack, t.state)} cr for this stack (scrap rate, paid when you dock)`),
      `the stack quote follows the new quantity; got: ${text}`,
    );
    assert.equal(t.state.player.salvageBay.items[ORE], 7, 'the bay holds old + 2');
  } finally { t.dom.restore(); }
});

test('the Cargo tab card is unchanged: market quote and origin line, never the dock scrap line', () => {
  const t = mount();
  try {
    assert.equal(addCargo(t.state, ORE, 5), 5, 'ordinary cargo lands in the hold');
    t.bag.setTab('cargo');
    const index = slotIndexFor(t.state, 'cargo', ORE);
    assert.ok(index >= 0);
    t.bag.pick(index);
    const text = t.cardText();
    let marketLine = 'No buyer in reach for this';
    try {
      const q = resolveCargoSellPrice(t.state, { state: t.state }, ORE);
      const each = q && !q.unsellable ? q.unitSell : 0;
      if (each > 0) marketLine = `${formatCount(each, t.state)} cr each · ${formatCount(each * 5, t.state)} cr for this stack`;
    } catch { /* the structural check below still pins the market wording */ }
    assert.ok(text.includes(marketLine), `the hold quote is still the market's; got: ${text}`);
    assert.ok(text.includes('Mined or found'), `the origin line is still shown for cargos; got: ${text}`);
    assert.ok(!text.includes('Dock pays'), 'the dock scrap line belongs to the Salvage tab only');
    assert.ok(!text.includes('scrap rate'));
  } finally { t.dom.restore(); }
});
