// fh2-feel-swarm-curve-28 (fix round): the Shipworks side rail's Fitted ranks panel.
// Drives the real createShipStage dock render (the same fake-DOM harness as
// shipworks-worker-fit.test.mjs) with a pilot record carrying a fitted rank, then with
// none, and clicks the panel's shortcut to prove it opens the utility chooser.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { createShipStage } from '../src/ui/station/screens/shipworks.js';
import { fakeDom, findAll } from './helpers/fake-dom.mjs';
import { buildSlotList } from '../src/systems/ships.js';
import { SHIPS } from '../src/data/ships.js';
import { createAdventurePilot } from '../src/data/pilotAdventure.js';
import { SWARM_RANK_SHOT_ID } from '../src/data/swarmRanks.js';

function shipworksDom() {
  const doc = fakeDom();
  const make = doc.createElement;
  const regions = new Map();
  doc.createElement = (tag) => {
    const node = make(tag);
    node.ownerDocument = doc;
    node.hidden = true;
    node.style.removeProperty = (key) => { delete node.style[key]; };
    node.hasAttribute = (key) => node.getAttribute(key) !== null;
    node.removeEventListener = () => {};
    node.remove = () => {};
    node.prepend = (...children) => children.forEach((child) => node.appendChild(child));
    node.insertBefore = (child) => node.appendChild(child);
    node.after = () => {}; node.before = () => {};
    node.replaceChildren = (...children) => { node.children.length = 0; children.forEach((child) => node.appendChild(child)); };
    node.getBoundingClientRect = () => ({ x: 0, y: 0, left: 0, top: 0, width: 0, height: 0, right: 0, bottom: 0 });
    node.getContext = () => null;
    node.contains = (child) => child?.parentNode === node;
    // The panel only appends its empty line while the cards box is childless; the stub has
    // no childElementCount, so model it or the empty line would always appear.
    Object.defineProperty(node, 'childElementCount', { get() { return node.children.length; } });
    node.querySelector = (selector) => {
      // The side render prepends the fitted-ranks panel into the circuit plate; give that
      // lookup one persistent node the test can then read back, instead of losing the panel.
      if (selector === '.sx-sw-circuit') return circuit;
      if (node.className === 'sx-sw-lot-dialog') {
        node.dialogParts ||= new Map();
        if (!node.dialogParts.has(selector)) node.dialogParts.set(selector, doc.createElement('div'));
        return node.dialogParts.get(selector);
      }
      if (node.className.split(/\s+/).includes('sx-sw')) {
        if (!regions.has(selector)) regions.set(selector, doc.createElement('div'));
        return regions.get(selector);
      }
      if (/^\[data-gauge-(?:value|ghost)\]$/.test(selector)) {
        node.gaugeNodes ||= new Map();
        if (!node.gaugeNodes.has(selector)) node.gaugeNodes.set(selector, doc.createElement('span'));
        return node.gaugeNodes.get(selector);
      }
      const attr = selector.match(/^\[(data-(?:buyship|buy|mode))(?:="([^"]*)")?\]$/);
      if (!attr) return null;
      const button = [...node.innerHTML.matchAll(/<button\b[^>]*>/g)]
        .find(([html]) => html.includes(`${attr[1]}="${attr[2] || ''}`));
      if (!button) return null;
      const control = doc.createElement('button');
      for (const [, key, value] of button[0].matchAll(/([\w-]+)="([^"]*)"/g)) control.setAttribute(key, value);
      control.disabled = /\sdisabled(?:\s|>)/.test(button[0]);
      control.parentNode = node;
      control.closest = (sel) => sel === `[${attr[1]}]` ? control : null;
      return control;
    };
    node.fire = async (target) => {
      for (const handler of node.listeners.click || []) await handler({ target, preventDefault() {}, stopPropagation() {} });
    };
    return node;
  };
  doc.createComment = () => doc.createElement('comment');
  doc.createElementNS = (_ns, tag) => doc.createElement(tag);
  doc.documentElement = doc.createElement('html');
  doc.body = doc.createElement('body');
  const circuit = doc.createElement('div');
  circuit.className = 'sx-sw-circuit';
  return { doc, regions, circuit };
}

function mountShipworks(fitted) {
  const keys = ['document', 'window', 'requestAnimationFrame', 'cancelAnimationFrame', 'setTimeout', 'clearTimeout', 'getComputedStyle'];
  const previous = new Map(keys.map(key => [key, globalThis[key]]));
  const dom = shipworksDom();
  globalThis.document = dom.doc;
  globalThis.window = { innerWidth: 1920, innerHeight: 1080, addEventListener() {}, removeEventListener() {},
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }) };
  globalThis.getComputedStyle = () => ({ position: 'static' });
  globalThis.requestAnimationFrame = () => 1; globalThis.cancelAnimationFrame = () => {};
  globalThis.setTimeout = () => 1; globalThis.clearTimeout = () => {};
  const state = createGameState(4242);
  state.ui.docked = true; state.ui.dockedStationId = 'station_helios';
  const hull = SHIPS.find(s => s.id === 'ship_kestrel');
  state.player.ownedShips = [{ defId: hull.id, fittings: Array(buildSlotList(hull).length).fill(null) }];
  state.player.activeShipIndex = 0;
  const pilot = createAdventurePilot();
  pilot.fitted = { ...fitted };
  state.player.pilot = pilot;
  state.render = { renderer: { getContext: () => ({ isContextLost: () => true }) } };
  const stage = createShipStage({ state, bus: createBus(), screenMemory: {
    read: (_screen, key, fallback) => ({ mode: 'fleet' })[key] ?? fallback, set() {},
  } });
  stage.onShow();
  return {
    ...dom, stage,
    dispose() {
      stage.dispose();
      for (const [key, value] of previous) { if (value === undefined) delete globalThis[key]; else globalThis[key] = value; }
    },
  };
}

const hasClass = (node, name) => node.className.split(/\s+/).includes(name);
function fittedPanel(circuit) {
  return circuit.children.find(node => hasClass(node, 'sx-rig-fit')) || null;
}

test('a pilot with a fitted rank sees its card in the Shipworks fitted-ranks panel, and the shortcut opens the utility chooser', () => {
  const mounted = mountShipworks({ [SWARM_RANK_SHOT_ID]: 2 });
  try {
    const panel = fittedPanel(mounted.circuit);
    assert.ok(panel, 'the fitted-ranks panel is prepended into the circuit plate');
    const headings = findAll(panel, node => node.tagName === 'h3');
    assert.equal(headings[0]?.textContent, 'Fitted ranks');
    assert.ok(hasClass(headings[0], 'sx-sw-band__label'), 'the heading wears the bomb-rack band label treatment');

    const cards = findAll(panel, node => hasClass(node, 'sx-rig-card'));
    assert.equal(cards.length, 1, 'one rank card for the one fitted primitive');
    assert.equal(cards[0].dataset.rankId, SWARM_RANK_SHOT_ID);
    assert.match(cards[0].getAttribute('aria-label') || '', /rank 2 of/, 'the card names its fitted rank');
    assert.match(cards[0].textContent, /Rank 2 \//);
    assert.equal(findAll(panel, node => hasClass(node, 'sx-rig-fit__empty')).length, 0, 'no empty line beside a fitted card');

    const shortcut = findAll(panel, node => node.tagName === 'button')
      .find(node => node.textContent === 'Buy or fit a rig');
    assert.ok(shortcut, 'the fit shortcut is in the panel');
    assert.ok(hasClass(shortcut, 'fh-key') && hasClass(shortcut, 'fh-key--small'),
      'the shortcut carries the same small-key treatment as the bomb-rack verbs');

    shortcut.click();
    const chooser = mounted.regions.get('.sx-sw__chooser');
    assert.ok(chooser, 'the stage has a chooser region');
    assert.match(chooser.innerHTML, /Compatible \w+ modules/, 'the shortcut opens the module chooser (its label names the slot: "Compatible Utility modules")');
    assert.match(chooser.innerHTML, /Utility/, 'the chooser is the utility slot\'s list');
    assert.ok(mounted.stage.el.classList.contains('is-choosing'), 'the panel is in its choosing state');
  } finally {
    mounted.dispose();
  }
});

test('a pilot with no fitted rank sees the empty line instead of a card', () => {
  const mounted = mountShipworks({});
  try {
    const panel = fittedPanel(mounted.circuit);
    assert.ok(panel, 'the fitted-ranks panel is prepended into the circuit plate');
    assert.equal(findAll(panel, node => hasClass(node, 'sx-rig-card')).length, 0, 'no rank cards without fitted ranks');
    const empty = findAll(panel, node => hasClass(node, 'sx-rig-fit__empty'));
    assert.equal(empty.length, 1);
    assert.equal(empty[0].textContent, 'No ranks fitted yet.');
  } finally {
    mounted.dispose();
  }
});
