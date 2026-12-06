// The bag's drop path: one command (cargo:jettisonStack), one sealed-freight question asked by the
// bag itself, one toast after a player drop. The old hud.js `cargo:jettison` route is gone.
//
// Run: node --test test/cargo-bag-jettison.test.mjs

import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

import { createBus } from '../src/core/eventBus.js';
import { createSimulation } from '../src/core/sim.js';
import { physics } from '../src/core/physics.js';
import { world } from '../src/systems/world.js';
import { economy } from '../src/systems/economy.js';
import { cargo as cargoSystem, addCargo } from '../src/systems/cargo.js';
import { createCargoBag } from '../src/ui/cargoBag.js';
import { installDom } from './helpers/hud-fake-dom.mjs';

const ORE = 'cmdty_ore_iron';
const COPPER = 'cmdty_ore_copper';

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

function mount({ answer = true, hold } = {}) {
  const hosted = boot();
  const dom = installDom();
  const asked = [];
  let release = null;
  const ask = (opts) => {
    asked.push(opts);
    if (answer === 'later') return new Promise((resolve) => { release = resolve; });
    return Promise.resolve(answer);
  };
  const root = dom.doc.createElement('div');
  dom.doc.body.appendChild(root);
  if (hold) hold(hosted.state);
  const bag = createCargoBag({ root, state: hosted.state, bus: hosted.bus, confirm: ask });
  const events = [];
  for (const name of ['cargo:jettison', 'cargo:jettisonStack', 'toast', 'cargo:jettisoned']) {
    hosted.bus.on(name, (p) => events.push({ name, p }));
  }
  bag.open();
  const click = (selector) => {
    const button = dom.doc.querySelector(selector);
    assert.ok(button, `${selector} is painted`);
    (button._listeners.get('click') || [])[0]({ stopPropagation() {}, preventDefault() {} });
  };
  return { ...hosted, bag, dom, events, asked, release: (v) => release(v), click };
}

const named = (events, name) => events.filter((e) => e.name === name).map((e) => e.p);
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

test('dropping a free stack sends cargo:jettisonStack with the slot and the full quantity, never cargo:jettison', () => {
  const t = mount({ hold: (s) => { addCargo(s, ORE, 13); addCargo(s, COPPER, 5); } });
  try {
    const slot = t.state.player.cargo.slots.findIndex((s) => s && s.commodityId === COPPER);
    t.bag.pick(slot);
    t.click('.sf-bag__act--drop');
    assert.deepEqual(named(t.events, 'cargo:jettisonStack'), [{ slotIndex: slot, qty: 5 }]);
    assert.equal(named(t.events, 'cargo:jettison').length, 0, 'the old lane-crossing event is gone');
    assert.equal(t.asked.length, 0, 'an ordinary drop asks nothing');
    assert.equal((t.state.player.cargo.items[COPPER] || 0), 0, 'the owner dumped the stack');
  } finally { t.dom.restore(); }
});

test('a sealed drop asks once; Yes sends confirmSealed and the pod exists; No leaves the hold', async () => {
  for (const answer of [true, false]) {
    const t = mount({
      answer,
      hold: (s) => {
        addCargo(s, ORE, 4);
        s.missions = { active: [{ id: 'run', status: 'active', preloadedCargo: true, params: { cmdtyId: ORE, qty: 4 } }] };
      },
    });
    try {
      t.bag.pick(0);
      t.click('.sf-bag__act--drop');
      await flush();
      assert.equal(t.asked.length, 1);
      assert.equal(t.asked[0].title, 'Drop sealed freight?');
      const stacks = named(t.events, 'cargo:jettisonStack');
      if (answer) {
        assert.equal(stacks.length, 2, 'the plain try, then the confirmed one');
        assert.equal(stacks[1].confirmSealed, true);
        assert.equal(t.state.player.cargo.items[ORE] || 0, 0);
        assert.ok((t.state.entityList || []).some((e) => e && e.data && e.data.jettisonedCargo === true), 'a crate exists');
      } else {
        assert.equal(stacks.length, 1);
        assert.equal(t.state.player.cargo.items[ORE], 4, 'a No leaves the hold unchanged');
      }
    } finally { t.dom.restore(); }
  }
});

test('sorting while the sealed question is open: Yes drops nothing and says the hold changed', async () => {
  const t = mount({
    answer: 'later',
    hold: (s) => {
      addCargo(s, COPPER, 5);
      addCargo(s, ORE, 4);
      s.missions = { active: [{ id: 'run', status: 'active', preloadedCargo: true, params: { cmdtyId: ORE, qty: 4 } }] };
    },
  });
  try {
    const slot = t.state.player.cargo.slots.findIndex((s) => s && s.commodityId === ORE);
    t.bag.pick(slot);
    t.click('.sf-bag__act--drop');
    await flush();
    assert.equal(t.asked.length, 1);
    // The hold shifts under the dialog: the sealed stack moves to another slot.
    const slots = t.state.player.cargo.slots;
    [slots[0], slots[1]] = [slots[1], slots[0]];
    const before = named(t.events, 'cargo:jettisonStack').length;
    t.release(true);
    await flush();
    assert.equal(named(t.events, 'cargo:jettisonStack').length, before, 'no command after the hold changed');
    assert.ok(named(t.events, 'toast').some((p) => p.text === 'The hold changed. Nothing was dropped.'));
    assert.equal(t.state.player.cargo.items[ORE], 4);
  } finally { t.dom.restore(); }
});

test('personal effects are refused with one plain toast and no command', () => {
  const t = mount({ hold: (s) => { addCargo(s, ORE, 3); s.story = { ...(s.story || {}), persistentCargo: [ORE] }; } });
  try {
    t.bag.pick(0);
    t.click('.sf-bag__act--drop');
    assert.equal(named(t.events, 'cargo:jettisonStack').length, 0);
    assert.ok(named(t.events, 'toast').some((p) => p.text === 'Personal effects stay aboard'));
  } finally { t.dom.restore(); }
});

test('the Jettisoned toast follows a player drop and only a player drop', () => {
  const t = mount({ hold: (s) => { addCargo(s, ORE, 3); } });
  try {
    t.bus.emit('cargo:jettisoned', { commodityId: ORE, amount: 2, legality: 'legal', holdRemaining: 0 });
    assert.equal(named(t.events, 'toast').length, 0, 'an auto-spill with no drop in flight does not toast');
    t.bag.pick(0);
    t.click('.sf-bag__act--drop');
    assert.ok(named(t.events, 'toast').some((p) => p.text === 'Jettisoned 3× Iron Ore'), 'the real dump toasts the real amount');
    assert.equal(named(t.events, 'toast').length, 1);
    t.bus.emit('cargo:jettisoned', { commodityId: ORE, amount: 1, legality: 'legal', holdRemaining: 0 });
    assert.equal(named(t.events, 'toast').length, 1, 'the arming is spent after one toast');
  } finally { t.dom.restore(); }
});

test('the flight HUD no longer carries the retired hold screen or the old jettison route', () => {
  const hud = readFileSync(new URL('../src/ui/hud.js', import.meta.url), 'utf8');
  const bag = readFileSync(new URL('../src/ui/cargoBag.js', import.meta.url), 'utf8');
  for (const gone of ['toggleCargoPanel', 'cargoPanelOpen', 'sf-cargo-panel', '__sfCargoBag', "'cargo:jettison'"]) {
    assert.ok(!hud.includes(gone), `hud.js must not contain ${gone}`);
  }
  assert.ok(!bag.includes("'cargo:jettison'"), 'the bag must not emit the old event');
  assert.ok(bag.includes("'cargo:jettisonStack'"));
});
