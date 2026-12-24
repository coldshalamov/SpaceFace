import assert from 'node:assert/strict';
import test from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createGameState, defaultPlayer } from '../src/core/gameState.js';
import { MAIN_TO_SIM_BUS_EVENTS } from '../src/core/mainToSimEventSurface.js';
import { MODULES } from '../src/data/modules.js';
import { SHIPS } from '../src/data/ships.js';
import { save } from '../src/save/saveSystem.js';
import { buildSlotList, ships as shipsPrototype } from '../src/systems/ships.js';
import { createShipStage, resolveShopGoal, shopGoalLine } from '../src/ui/station/screens/shipworks.js';
import { fakeDom } from './helpers/fake-dom.mjs';

const HITCH = SHIPS.find((s) => s.id === 'ship_kestrel');
const PELICAN = SHIPS.find((s) => s.id === 'ship_pelican');
const SHIV = SHIPS.find((s) => s.id === 'ship_wasp');
const WINCH = MODULES.find((m) => m.id === 'mod_winch_hd');
const PINBALL = MODULES.find((m) => m.id === 'mod_pinball_rush');
const PDS = MODULES.find((m) => m.id === 'mod_pds_servo_s');

function boot({ stationId = 'station_helios', credits = 10600 } = {}) {
  const state = createGameState(4242);
  state.mode = 'flight';
  state.simTime = 60;
  state.tick = 3600;
  state.world.currentSectorId = 'sector_helios_prime';
  state.player.credits = credits;
  state.player.ownedShips = [{
    defId: HITCH.id,
    fittings: new Array(buildSlotList(HITCH).length).fill(null),
    fittedInstances: {},
    appearance: null,
  }];
  state.player.activeShipIndex = 0;
  state.ui.docked = true;
  state.ui.dockedStationId = stationId;
  state.entities.set(1, {
    id: 1,
    alive: true,
    type: 'ship',
    hull: 170,
    shield: 40,
    cap: 110,
    data: { defId: HITCH.id, fittings: [], sectorId: 'sector_helios_prime' },
  });
  state.playerId = 1;

  const bus = createBus();
  const goalEvents = [];
  bus.on('economy:chargeCredits', (payload) => {
    state.player.credits -= payload.amount;
  });
  bus.on('shopGoal:changed', (payload) => goalEvents.push(payload));

  const ships = Object.assign({}, shipsPrototype, { _instSeq: 0 });
  ships.init({ state, bus, helpers: {} });
  return { state, bus, ships, goalEvents };
}

test('defaultPlayer starts with shopGoal null and older snapshots restore null', () => {
  assert.equal(defaultPlayer().shopGoal, null);
  const state = createGameState(1);
  state.player.shopGoal = { kind: 'module', id: 'mod_winch_hd' };
  const saver = Object.create(save);
  saver.state = state;
  saver._restorePlayer({ credits: 4200, ownedShips: [], activeShipIndex: 0 });
  assert.equal(state.player.shopGoal, null);
  assert.equal(state.player.credits, 4200);
});

test('mainToSimEventSurface forwards ui:setShopGoal', () => {
  assert.equal(MAIN_TO_SIM_BUS_EVENTS.has('ui:setShopGoal'), true);
});

test('shopGoalLine formats remaining credits and in reach', () => {
  assert.equal(shopGoalLine(WINCH, 14000, 10600), 'Heavy-Duty Winch: 3,400 to go');
  assert.equal(shopGoalLine(WINCH, 14000, 14000), 'Heavy-Duty Winch: in reach');
  assert.equal(shopGoalLine(WINCH, 14000, 20000), 'Heavy-Duty Winch: in reach');
  assert.equal(shopGoalLine(PELICAN, 12000, 5000), 'Pelican: 7,000 to go');
});

test('resolveShopGoal uses station offer at Helios and catalog price elsewhere', () => {
  const { state } = boot({ stationId: 'station_helios', credits: 10600 });
  state.player.shopGoal = { kind: 'module', id: WINCH.id };
  const heliosWinch = resolveShopGoal(state);
  assert.equal(heliosWinch.price, 14000);
  assert.equal(heliosWinch.remaining, 3400);
  assert.equal(heliosWinch.line, 'Heavy-Duty Winch: 3,400 to go');

  state.player.shopGoal = { kind: 'module', id: PINBALL.id };
  assert.equal(resolveShopGoal(state).price, 18000);
  state.player.shopGoal = { kind: 'module', id: PDS.id };
  assert.equal(resolveShopGoal(state).price, 23000);

  state.ui.dockedStationId = 'station_ceres';
  state.player.shopGoal = { kind: 'module', id: WINCH.id };
  assert.equal(resolveShopGoal(state).price, 12000);
  assert.equal(resolveShopGoal(state).line, 'Heavy-Duty Winch: 1,400 to go');

  state.ui.dockedStationId = 'station_helios';
  state.player.shopGoal = { kind: 'ship', id: PELICAN.id };
  assert.equal(resolveShopGoal(state).price, 12000);
  state.ui.dockedStationId = 'station_ceres';
  assert.equal(resolveShopGoal(state).price, 15000);
});

test('ui:setShopGoal sets, replaces, rejects bad ids, and clears on null or purchase', () => {
  const { state, bus, ships, goalEvents } = boot({ stationId: 'station_helios', credits: 120000 });

  bus.emit('ui:setShopGoal', { kind: 'module', id: WINCH.id });
  assert.deepEqual(state.player.shopGoal, { kind: 'module', id: WINCH.id });

  // Invalid id does not overwrite an existing valid goal.
  bus.emit('ui:setShopGoal', { kind: 'module', id: 'mod_does_not_exist' });
  assert.deepEqual(state.player.shopGoal, { kind: 'module', id: WINCH.id });

  // Buying a different module keeps the goal.
  bus.emit('ui:buyModule', { defId: PINBALL.id, shipIndex: 0 });
  assert.deepEqual(state.player.shopGoal, { kind: 'module', id: WINCH.id });

  // Buying the pinned module clears the goal and emits shopGoal:changed.
  bus.emit('ui:buyModule', { defId: WINCH.id, shipIndex: 0 });
  assert.equal(state.player.shopGoal, null);
  assert.deepEqual(goalEvents.at(-1), { shopGoal: null });

  // Ship goal cleared by buying the pinned ship, kept when buying another ship.
  bus.emit('ui:setShopGoal', { kind: 'ship', id: PELICAN.id });
  assert.deepEqual(state.player.shopGoal, { kind: 'ship', id: PELICAN.id });
  bus.emit('ui:buyShip', { defId: SHIV.id });
  assert.deepEqual(state.player.shopGoal, { kind: 'ship', id: PELICAN.id });
  bus.emit('ui:buyShip', { defId: PELICAN.id });
  assert.equal(state.player.shopGoal, null);

  // Explicit clear works with id: null.
  bus.emit('ui:setShopGoal', { kind: 'module', id: PDS.id });
  assert.deepEqual(state.player.shopGoal, { kind: 'module', id: PDS.id });
  bus.emit('ui:setShopGoal', { kind: null, id: null });
  assert.equal(state.player.shopGoal, null);

  // Used impound lot purchase also clears matching ship goal.
  state.player.shopGoal = { kind: 'ship', id: SHIV.id };
  state.lossLedger = {
    impound: {
      listingId: 'lot-1',
      lossId: 'loss-1',
      defId: SHIV.id,
      stationId: 'station_helios',
      listPrice: 10000,
      price: 10000,
      ask: 10000,
      hold: null,
    },
  };
  assert.equal(ships.buyImpound(state.lossLedger.impound), true);
  assert.equal(state.player.shopGoal, null);
});

function shipworksDom() {
  const doc = fakeDom();
  const make = doc.createElement;
  const regions = new Map();
  const makeSlotMirror = (owner) => {
    const slot = {
      innerHTML: '',
      getAttribute() { return null; },
      setAttribute() {},
      removeAttribute() {},
      querySelector() { return null; },
      querySelectorAll() { return []; },
      classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
    };
    const extract = (html) => {
      const marker = '<div class="sx-goal-slot">';
      const start = html.indexOf(marker);
      if (start < 0) return '';
      let i = start + marker.length;
      let depth = 1;
      while (i < html.length && depth > 0) {
        const nextOpen = html.indexOf('<div', i);
        const nextClose = html.indexOf('</div>', i);
        if (nextClose < 0) break;
        if (nextOpen >= 0 && nextOpen < nextClose) { depth += 1; i = nextOpen + 4; }
        else { depth -= 1; if (depth === 0) return html.slice(start + marker.length, nextClose); i = nextClose + 6; }
      }
      return '';
    };
    return {
      sync() {
        slot.innerHTML = extract(owner.innerHTML);
        return slot;
      },
      node: slot,
    };
  };
  doc.createComment = (text) => ({ nodeType: 8, textContent: text, parentNode: null, before() {}, after() {}, remove() {} });
  doc.createTextNode = (text) => ({ nodeType: 3, textContent: String(text ?? ''), parentNode: null, before() {}, after() {}, remove() {} });
  doc.createElement = (tag) => {
    const node = make(tag);
    node.ownerDocument = doc;
    node.hidden = true;
    node.isConnected = true;
    node.style.removeProperty = (key) => { delete node.style[key]; };
    node.hasAttribute = (key) => node.getAttribute(key) !== null;
    node.removeEventListener = () => {};
    node.remove = () => {};
    node.before = () => {};
    node.after = () => {};
    node.prepend = (...children) => children.forEach((child) => node.appendChild(child));
    node.insertBefore = (child) => node.appendChild(child);
    node.getBoundingClientRect = () => ({ x: 0, y: 0, left: 0, top: 0, width: 0, height: 0, right: 0, bottom: 0 });
    node.getContext = () => null;
    node.contains = (child) => child?.parentNode === node;
    node.matches = () => false;
    node._goalButtons = new Map();
    const parseButtons = (selector) => {
      const attr = selector.match(/^\[(data-[\w-]+)(?:="([^"]*)")?\]$/);
      if (!attr) return [];
      const re = attr[2] != null
        ? new RegExp(`<button\\b[^>]*${attr[1]}="${attr[2].replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"[^>]*>([\\s\\S]*?)<\\/button>`, 'g')
        : new RegExp(`<button\\b[^>]*${attr[1]}(?:="[^"]*")?[^>]*>([\\s\\S]*?)<\\/button>`, 'g');
      return [...node.innerHTML.matchAll(re)].map((match) => {
        const openTag = match[0].slice(0, match[0].indexOf('>') + 1);
        const existing = attr[1] === 'data-save-goal-id' ? node._goalButtons.get(openTag.match(/data-save-goal-id="([^"]*)"/)?.[1]) : null;
        if (existing) return existing;
        const control = doc.createElement('button');
        for (const [, key, value] of openTag.matchAll(/([\w-]+)="([^"]*)"/g)) control.setAttribute(key, value);
        control.textContent = match[1].replace(/<[^>]+>/g, '');
        control.disabled = /\sdisabled(?:\s|>)/.test(openTag);
        control.parentNode = node;
        control.closest = (sel) => sel.split(',').some(part => part.trim() === `[${attr[1]}]`) ? control : null;
        const saveId = control.getAttribute('data-save-goal-id');
        if (saveId) node._goalButtons.set(saveId, control);
        return control;
      });
    };
    const slotMirror = makeSlotMirror(node);
    const oldSet = Object.getOwnPropertyDescriptor(node, 'innerHTML');
    if (!oldSet) {
      let html = '';
      Object.defineProperty(node, 'innerHTML', {
        configurable: true,
        get() { return html; },
        set(val) {
          html = String(val ?? '');
          node._goalButtons.clear();
          slotMirror.sync();
        },
      });
    }
    node.querySelector = (selector) => {
      if (node.classList.contains('sx-sw')) {
        if (selector === '[data-mode="buy"]') {
          const btn = doc.createElement('button');
          btn.setAttribute('data-mode', 'buy');
          btn.closest = (sel) => sel === '[data-mode]' ? btn : null;
          return btn;
        }
        if (!regions.has(selector)) regions.set(selector, doc.createElement('div'));
        return regions.get(selector);
      }
      if (/^\[data-gauge-(?:value|ghost)\]$/.test(selector)) {
        node.gaugeNodes ||= new Map();
        if (!node.gaugeNodes.has(selector)) node.gaugeNodes.set(selector, doc.createElement('span'));
        return node.gaugeNodes.get(selector);
      }
      if (selector === '.sx-sw-lot-dialog__body' || selector === '.sx-sw-lot-dialog__context') {
        node._lotNodes ||= new Map();
        if (!node._lotNodes.has(selector)) node._lotNodes.set(selector, doc.createElement('div'));
        return node._lotNodes.get(selector);
      }
      if (selector === '.sx-sw-circuit') {
        node._circuit ||= doc.createElement('div');
        return node._circuit;
      }
      if (selector === '.sx-goal-slot') return slotMirror.node;
      if (selector.startsWith('[')) return parseButtons(selector)[0] || null;
      return null;
    };
    node.querySelectorAll = (selector) => {
      if (node.classList.contains('sx-sw')) {
        if (selector === '.sx-goal-slot') {
          return ['.sx-sw__chooser', '.sx-sw__side'].map((k) => regions.get(k)?.querySelector('.sx-goal-slot')).filter(Boolean);
        }
        if (selector === '[data-save-goal-id]') {
          return ['.sx-sw__chooser', '.sx-sw__side'].flatMap((k) => regions.get(k)?.querySelectorAll('[data-save-goal-id]') || []);
        }
        return [];
      }
      if (selector === '.sx-goal-slot') return [slotMirror.node];
      if (selector === '[data-save-goal-id]') return parseButtons('[data-save-goal-id]');
      if (selector === '.sx-sw-row[data-buy]') return [];
      return [];
    };
    node.fire = async (target) => {
      for (const handler of node.listeners.click || []) await handler({ target, preventDefault() {}, stopPropagation() {} });
    };
    return node;
  };
  doc.createElementNS = (_ns, tag) => doc.createElement(tag);
  doc.documentElement = doc.createElement('html');
  doc.body = doc.createElement('body');
  return { doc, regions };
}

test('Shipworks and Rig show why you want items, pin with live remaining, and clear on purchase', async () => {
  const dom = shipworksDom();
  const previous = new Map(['document', 'window', 'requestAnimationFrame', 'cancelAnimationFrame', 'setTimeout', 'clearTimeout']
    .map((key) => [key, globalThis[key]]));
  globalThis.document = dom.doc;
  globalThis.window = { innerWidth: 1920, innerHeight: 1080, addEventListener() {}, removeEventListener() {}, matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }) };
  globalThis.requestAnimationFrame = (fn) => { if (typeof fn === 'function') fn(); return 1; };
  globalThis.cancelAnimationFrame = () => {};
  globalThis.setTimeout = () => 1;
  globalThis.clearTimeout = () => {};
  let stage;
  try {
    const { state, bus } = boot({ stationId: 'station_helios', credits: 10600 });
    state.render = { renderer: { getContext: () => ({ isContextLost: () => true }) } };
    stage = createShipStage({ state, bus, screens: {} }, { host: 'dock' });
    stage.onShow();

    const side = dom.regions.get('.sx-sw__side');
    const rail = dom.regions.get('.sx-sw__list');
    const chooser = dom.regions.get('.sx-sw__chooser');
    const slotfield = dom.regions.get('.sx-sw__slotfield');

    // Open the Hitch's utility slot Rig chooser (use real click node from slotfield or rendered button).
    const utilitySlot = buildSlotList(HITCH).findIndex((slot) => slot.type === 'utility');
    assert.ok(utilitySlot >= 0);
    const slotBtn = dom.doc.createElement('button');
    slotBtn.setAttribute('data-spatial-slot', String(utilitySlot));
    slotBtn.closest = (sel) => sel === '[data-spatial-slot]' ? slotBtn : null;
    await slotfield.fire(slotBtn);

    assert.ok(chooser.innerHTML.includes('Heavy-Duty Winch'));
    assert.ok(chooser.innerHTML.includes('Pinball Rush'));
    assert.ok(chooser.innerHTML.includes('Point-Defense Servo S'));
    // Why-I-want-it copy is visibly rendered directly on each row (not only hidden in sx-modrow__long).
    assert.ok(chooser.innerHTML.includes('sx-modrow__why'));
    assert.ok(chooser.innerHTML.includes('Reels a line in faster'));
    assert.ok(chooser.innerHTML.includes('Hold Boost while aiming at an enemy'));
    assert.ok(chooser.innerHTML.includes('Knocks down a shot or a missile'));

    // Pin Heavy-Duty Winch from the Rig chooser.
    const winchToggle = chooser.querySelector(`[data-save-goal-id="${WINCH.id}"]`);
    assert.ok(winchToggle, 'Heavy-Duty Winch should expose Save for this');
    assert.equal(winchToggle.getAttribute('aria-pressed'), 'false');
    await chooser.fire(winchToggle);

    assert.deepEqual(state.player.shopGoal, { kind: 'module', id: WINCH.id });
    assert.equal(winchToggle.getAttribute('aria-pressed'), 'true');
    assert.equal(winchToggle.textContent, 'Saving for this');
    const goalSlot = chooser.querySelector('.sx-goal-slot');
    assert.ok(goalSlot.innerHTML.includes('Heavy-Duty Winch: 3,400 to go'));
    assert.ok(goalSlot.innerHTML.includes('14,000 cr'));

    // Live remaining updates as credits change (14,000 -> in reach).
    state.player.credits = 14000;
    stage.refresh({ state, bus });
    assert.ok(chooser.querySelector('.sx-goal-slot').innerHTML.includes('Heavy-Duty Winch: in reach'));

    // Buying the goal clears the banner and unpins the toggle.
    bus.emit('ui:buyModule', { defId: WINCH.id, shipIndex: 0 });
    assert.equal(state.player.shopGoal, null);
    assert.equal(chooser.querySelector('.sx-goal-slot').innerHTML, '');
    const winchToggleAfter = chooser.querySelector(`[data-save-goal-id="${WINCH.id}"]`);
    assert.equal(winchToggleAfter.getAttribute('aria-pressed'), 'false');
    assert.equal(winchToggleAfter.textContent, 'Save for this');

    // Switch to For Sale mode: hull shows why I want it, Save for this pins Pelican at Helios offer (12,000 cr).
    const buyTab = stage.el.querySelector('[data-mode="buy"]');
    await stage.el.querySelector('.sx-seg').fire(buyTab);
    const pelicanRow = rail.querySelector(`[data-buy="${PELICAN.id}"]`);
    assert.ok(pelicanRow);
    await rail.fire(pelicanRow);

    assert.ok(side.innerHTML.includes('sx-sw-side__why'));
    assert.ok(side.innerHTML.includes('Doubles mining hardpoints'));
    const pelicanToggle = side.querySelector(`[data-save-goal-id="${PELICAN.id}"]`);
    assert.ok(pelicanToggle);
    await side.fire(pelicanToggle);
    assert.deepEqual(state.player.shopGoal, { kind: 'ship', id: PELICAN.id });
    assert.ok(side.querySelector('.sx-goal-slot').innerHTML.includes('Pelican: 12,000 to go'));
  } finally {
    stage?.dispose();
    for (const [key, value] of previous) {
      if (value === undefined) delete globalThis[key];
      else globalThis[key] = value;
    }
  }
});
