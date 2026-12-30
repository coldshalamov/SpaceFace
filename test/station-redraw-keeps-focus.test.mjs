// A docked redraw replaces the control under a keyboard or pad player's highlight. The highlight
// must land on the redrawn copy, or on the control that follows from the press, never nowhere.
import test from 'node:test';
import assert from 'node:assert/strict';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { serviceQuote } from '../src/ui/station/serviceQuotes.js';
import { createConcourseScreen } from '../src/ui/station/screens/concourse.js';
import { createContractsScreen } from '../src/ui/station/screens/contracts.js';
import { createIndustryScreen } from '../src/ui/station/screens/industry.js';
import { installDom } from './helpers/mini-dom.mjs';

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function dock(t, screenOf, state) {
  const dom = installDom();
  // Holds fire at once without a frame clock.
  globalThis.requestAnimationFrame = undefined;
  const bus = createBus();
  const screen = screenOf({ state, bus, station: { id: 'station_helios', name: 'Helios Station', type: 'refinery' } });
  document.body.appendChild(screen.el);
  screen.onShow({ state, bus });
  t.after(() => { screen.onHide(); screen.dispose(); dom.restore(); });
  const focus = (selector) => {
    const el = screen.el.querySelector(selector);
    assert.ok(el, `${selector} is on screen`);
    el.focus();
    return el;
  };
  const focused = (selector, message) => {
    const el = screen.el.querySelector(selector);
    assert.ok(el, `${selector} is on screen`);
    assert.equal(document.activeElement === el, true, message);
    return el;
  };
  return { screen, bus, focus, focused };
}

function hub(t) {
  const state = createGameState(4242);
  const ship = { id: 1, type: 'ship', alive: true, hull: 60, hullMax: 100, armorHp: 0, armorMax: 0 };
  state.playerId = 1;
  state.entities = new Map([[1, ship]]);
  state.fuel = { current: 80, max: 100 };
  state.player.credits = 50000;
  state.player.cargo = { items: {}, usedVolume: 0, usedMass: 0, capVolume: 40, capMass: 40 };
  state.ui = { ...(state.ui || {}), docked: true, dockedStationId: 'station_helios' };
  return { state, ship, ...dock(t, (ctx) => createConcourseScreen(ctx, { serviceQuote }), state) };
}

test('a credit tick in the hub updates the purse and leaves the doors standing', (t) => {
  const h = hub(t);
  const door = h.focus('[data-cc-door="market"]');
  h.state.player.credits = 51234;
  h.screen.refresh();
  assert.match(h.screen.el.querySelector('.sx-cc__credits-v').textContent, /51,234/);
  h.focused('[data-cc-door="market"]');
  assert.equal(document.activeElement === door, true, 'the door itself was not rebuilt');
});

test('repairing from the hub keeps the highlight on Repair, and other focus is left alone', (t) => {
  const h = hub(t);
  const before = h.focus('[data-cc-service="repair"]');
  h.ship.hull = h.ship.hullMax;
  h.screen.refresh();
  const after = h.focused('[data-cc-service="repair"]', 'Repair is still highlighted');
  assert.notEqual(after === before, true, 'the key was redrawn');
  // The key still held from that press must not press the redrawn key again.
  const press = (repeat, key = 'Enter') => {
    const ev = { key, repeat, prevented: false, preventDefault() { this.prevented = true; } };
    for (const fn of after.listeners.keydown || []) fn(ev);
    return ev.prevented;
  };
  assert.equal(press(true), true);
  assert.equal(press(true, ' '), true);
  assert.equal(press(false), false, 'a new press works');

  const outside = document.createElement('button');
  document.body.appendChild(outside);
  outside.focus();
  h.ship.hull = 40;
  h.screen.refresh();
  assert.equal(document.activeElement === outside, true, 'a redraw never takes focus from another surface');
});

const offer = (id, title) => ({
  id, title, type: 'cargo_delivery', reward: 500, status: 'offered', factionId: null, clauses: [], collateral: 0,
  destStationId: 'station_ceres', destSectorId: 'sector_ceres_belt', params: {},
});

function jobs(t) {
  const board = { slots: [offer('job_a', 'Medicine run'), offer('job_b', 'Ore run')] };
  const state = {
    mode: 'flight', simTime: 0,
    ui: { docked: true, dockedStationId: 'station_helios', trackedMissionId: null },
    player: { credits: 1000, cargo: { items: {}, capVolume: 60, capMass: 60 }, stats: { rep: {} } },
    missions: { boards: { station_helios: board }, active: [], completedLog: [{ type: 'mining', count: 1, success: 1, fail: 0 }] },
    crew: { members: [] }, world: { currentSectorId: 'sector_helios_prime' }, settings: {}, entities: new Map(),
  };
  const h = dock(t, createContractsScreen, state);
  const take = (id, as = id) => {
    const row = board.slots.find((slot) => slot.id === id);
    board.slots = board.slots.filter((slot) => slot !== row);
    state.missions.active.push({ ...row, id: as, sourceOfferId: id, status: 'active' });
    h.bus.emit('mission:updated', { missionId: id });
  };
  return { state, take, ...h };
}

test('a mission update keeps the highlighted job highlighted', (t) => {
  const h = jobs(t);
  h.screen.el.querySelector('[data-mid="job_b"]').click();
  h.focus('[data-mid="job_b"]');
  h.bus.emit('mission:updated', {});
  h.focused('[data-mid="job_b"]');
});

test('pressing a job row keeps the highlight on that row', (t) => {
  const h = jobs(t);
  const id = h.screen.el.querySelector('[data-mid][aria-selected="false"]').getAttribute('data-mid');
  h.focus(`[data-mid="${id}"]`).click();
  h.focused(`[data-mid="${id}"][aria-selected="true"]`);
});

test('accepting a job lands on that job\'s Track key, never on the next offer\'s Accept', async (t) => {
  const h = jobs(t);
  h.screen.el.querySelector('[data-mid="job_a"]').click();
  h.bus.on('ui:acceptMission', ({ missionId }) => h.take(missionId, 'held_7'));
  h.focus('[data-accept="job_a"]').click();
  await wait(120);
  h.focused('[data-track="held_7"]');
});

test('a refused job hands the highlight back to Accept', async (t) => {
  const h = jobs(t);
  h.screen.el.querySelector('[data-mid="job_a"]').click();
  h.focus('[data-accept="job_a"]').click();
  await wait(120);
  h.focused('[data-accept="job_a"]');
});

test('tracking a job keeps the highlight on Track', async (t) => {
  const h = jobs(t);
  h.take('job_a');
  h.focus('[data-track="job_a"]').click();
  h.state.ui.trackedMissionId = 'job_a';
  await wait(120);
  h.focused('[data-track="job_a"]');
});

test('Fabricate that can no longer run hands the highlight to its blueprint', (t) => {
  const state = {
    player: { researchedNodes: [], moduleInventory: [], ownedShips: [], cargo: { items: { cmdty_ore_iron: 30 } } },
    ui: { docked: true, dockedStationId: 'station_ceres' }, crafting: { queues: {} },
  };
  const h = dock(t, createIndustryScreen, state);
  const id = h.focus('[data-build]:not([disabled])').getAttribute('data-build');
  h.bus.emit('craft:queueChanged', {});
  h.focused('[data-build]:not([disabled])', 'still able to run: Fabricate keeps it');
  state.player.cargo.items = {};
  h.bus.emit('craft:complete', {});
  h.focused(`.sx-ind__list [data-bp="${id}"]`);
});
