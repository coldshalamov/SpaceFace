// station-hold-sell-quote.test.mjs
//
// The Cargo hold popover names the price the berth actually pays. Standing, strikes, market
// days and ending terms all move the economy owner's sell quote; the Market's Sell column reads
// that quote, so the hold must read it too instead of the raw board row. Driven through the real
// station app: the door-head hold control is clicked, which opens the real popover.

import test from 'node:test';
import assert from 'node:assert/strict';

import { installDom } from './helpers/mini-dom.mjs';
import { createStationApp } from '../src/ui/station/stationApp.js';
import { economy } from '../src/systems/economy.js';
import { holdUnitSellPrice } from '../src/ui/station/stationHubModel.js';

const SID = 'station_helios';
const CMDTY = 'cmdty_ore_iron';

function makeState() {
  return {
    meta: { seed: 4242 },
    simTime: 600,
    mode: 'flight',
    player: {
      credits: 5000,
      cargo: { items: { [CMDTY]: 6 }, capVolume: 40, capMass: 60, usedVolume: 6, slotCount: 0, slots: [] },
      ownedShips: [{ defId: 'ship_kestrel', fittings: [] }],
      activeShipIndex: 0,
      stats: {}, hints: {}, tradeLedger: [], tradeLots: {}, marketMemory: {},
    },
    // A friend of the station's owner: priceModForState lifts the sell multiplier to 1.2.
    factions: { faction_scn: { rep: 1000 } },
    world: { currentSectorId: 'sector_helios_prime' },
    ui: { docked: true, dockedStationId: SID, trackedMissionId: null },
    missions: { active: [], completed: [] },
    story: { persistentCargo: [], flags: {} },
    economy: { markets: {} },
    entities: new Map(),
    entityList: [],
    settings: { video: {}, gameplay: {}, audio: {}, controls: {} },
    nav: {},
    input: { actions: {} },
  };
}

function makeLiveEconomy(state) {
  const owner = Object.create(economy);
  owner.state = state;
  owner.bus = { emit() {} };
  owner.ctx = { state, bus: owner.bus };
  owner.ensureMarket(SID);
  return owner;
}

/** Mount the real station app over the shared mini page; returns the app and its root. */
function mountStation(state, economyOwner) {
  const dom = installDom();
  const doc = dom.document;
  doc.addEventListener = () => {};
  doc.removeEventListener = () => {};
  doc.hidden = false;
  const saved = {
    window: globalThis.window,
    localStorage: globalThis.localStorage,
    Element: globalThis.Element,
    Node: globalThis.Node,
    HTMLElement: globalThis.HTMLElement,
    ResizeObserver: globalThis.ResizeObserver,
    IntersectionObserver: globalThis.IntersectionObserver,
  };
  globalThis.window = {
    addEventListener() {}, removeEventListener() {},
    devicePixelRatio: 1,
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    localStorage: { getItem: () => null, setItem() {} },
    innerWidth: 1600, innerHeight: 900,
    parent: null, frameElement: null,
  };
  globalThis.localStorage = globalThis.window.localStorage;
  globalThis.ResizeObserver = class { observe() {} disconnect() {} unobserve() {} };
  globalThis.IntersectionObserver = class { observe() {} disconnect() {} unobserve() {} };
  // floating-ui's isElement/isNode probe `instanceof Element`; no mini node is a real element,
  // and a plain class makes every guard answer false so autoUpdate degrades to a no-op.
  globalThis.Element = class Element {};
  globalThis.Node = class Node {};
  globalThis.HTMLElement = class HTMLElement {};
  globalThis.window.Element = globalThis.Element;
  globalThis.window.Node = globalThis.Node;
  globalThis.window.HTMLElement = globalThis.HTMLElement;
  globalThis.window.document = doc;
  doc.defaultView = globalThis.window;
  globalThis.window.getComputedStyle = globalThis.getComputedStyle;
  const rootEl = doc.createElement('div');
  doc.body.appendChild(rootEl);
  const bus = { on() { return () => {}; }, off() {}, emit() {} };
  const registry = { get: (name) => (name === 'economy' ? economyOwner : null) };
  const ctx = { state, bus, registry, screenMemory: { read: () => null, write() {}, get: () => null, set() {} } };
  const app = createStationApp(rootEl, ctx, {});
  app.onShow(ctx);
  return {
    app,
    rootEl,
    ctx,
    restore() {
      try { app.dispose(); } catch (_) { /* already gone */ }
      dom.restore();
      for (const [key, value] of Object.entries(saved)) {
        if (value === undefined) delete globalThis[key];
        else globalThis[key] = value;
      }
    },
  };
}

function openHoldPopover(rootEl) {
  const hold = rootEl.querySelector('[data-hold]');
  assert.ok(hold, 'the door head must carry the real hold control');
  hold.click();
  const pop = rootEl.querySelector('.sx-pop');
  assert.equal(pop.hidden, false, 'the hold control opens the manifest');
  const row = pop.querySelector('.sx-holdrow__quote');
  assert.ok(row, 'the manifest lists the held commodity with its quote');
  return { pop, row, text: row.textContent };
}

test('the hold quotes the same sell price the Market pays, not the raw board row', () => {
  const state = makeState();
  const owner = makeLiveEconomy(state);
  const quote = owner.quote(SID, CMDTY, 'sell', 1);
  const lot = owner.quote(SID, CMDTY, 'sell', 6);
  const board = holdUnitSellPrice(state, SID, CMDTY);
  assert.equal(quote.ok, true);
  assert.equal(quote.qty, 1);
  assert.ok(Number.isSafeInteger(quote.total));
  assert.notEqual(quote.total, board, 'precondition: the berth quote differs from the raw board price');

  const station = mountStation(state, owner);
  try {
    const { text } = openHoldPopover(station.rootEl);
    assert.equal(lot.qty, 6);
    assert.match(text, new RegExp(`^${lot.total}\\b`), 'the row total is the actual six-unit sale');
    if (lot.total === quote.total * 6) assert.match(text, new RegExp(`cr · ${quote.total} / unit`));
    else assert.match(text, /cr · 6 to sell/);
    assert.doesNotMatch(text, new RegExp(`cr · ${board} / unit`), 'the raw board price is not what the station pays');
  } finally {
    station.restore();
  }
});

test('the station quotes only the free part of a delivery and keeps sealed lots inspectable', () => {
  for (const reserved of [4, 6]) {
    const state = makeState();
    const owner = makeLiveEconomy(state);
    state.missions.active.push({ id: 'delivery', status: 'active', preloadedCargo: true,
      params: { cmdtyId: CMDTY, qty: reserved } });
    const station = mountStation(state, owner);
    try {
      const { pop, text } = openHoldPopover(station.rootEl);
      const button = pop.querySelector('[data-hold-item]');
      const label = button.getAttribute('aria-label');
      assert.equal(button.getAttribute('data-hold-item'), CMDTY);
      assert.match(label, /Iron Ore/);
      if (reserved === 4) {
        const lot = owner.quote(SID, CMDTY, 'sell', 2);
        assert.equal(lot.qty, 2);
        assert.match(text, new RegExp(`^${lot.total} cr · 2 to sell`));
        assert.match(label, new RegExp(`4 reserved\\. 2 units for ${lot.total} credits`));
        assert.match(pop.querySelector('.sx-holdrow__load').textContent, /4 reserved/);
      } else {
        assert.match(text, /Reserved/);
        assert.match(label, /View in Market/);
        assert.doesNotMatch(label, /sell|credits/i);
      }
    } finally { station.restore(); }
  }
});

test('without an economy owner the hold still shows the board fallback price', () => {
  const state = makeState();
  makeLiveEconomy(state); // the berth's board rows exist; the registry just has no owner
  const fallback = holdUnitSellPrice(state, SID, CMDTY);
  assert.ok(Number.isSafeInteger(fallback) && fallback > 0);

  const station = mountStation(state, null);
  try {
    const { text } = openHoldPopover(station.rootEl);
    assert.match(text, new RegExp(`cr · ${fallback} / unit`), 'the fallback price still reaches the row');
    assert.match(text, new RegExp(`^${fallback * 6}\\b`));
  } finally {
    station.restore();
  }
});
