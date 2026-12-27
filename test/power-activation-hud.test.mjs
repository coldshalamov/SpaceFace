import test from 'node:test';
import assert from 'node:assert/strict';
import { createBus } from '../src/core/eventBus.js';
import { powerOutcome } from '../src/systems/powerVerbs.js';
import { admitReceipt } from '../src/ui/hudAttention.js';
import { mountOrreryCluster, readOrdnanceModel } from '../src/ui/orrery/hudAdapter.js';
import { previewOrdnanceState } from './fixtures/previewOrdnanceState.mjs';
import { fakeDom, findAll } from './helpers/fake-dom.mjs';
import { enableHtmlMarkup } from './helpers/fake-dom-markup.mjs';

function installDom() {
  const previousDoc = globalThis.document;
  const previousWin = globalThis.window;
  const doc = enableHtmlMarkup(fakeDom()); // the visor readouts build markup and query it back
  const create = doc.createElement;
  doc.createElement = (tag) => {
    const node = create(tag);
    node.remove = () => {
      if (node.parentNode) node.parentNode.children = node.parentNode.children.filter((child) => child !== node);
      node.parentNode = null;
    };
    return node;
  };
  doc.createElementNS = (_, tag) => doc.createElement(tag);
  doc.documentElement = doc.createElement('html');
  doc.body = doc.createElement('body');
  const canvas = doc.createElement('canvas');
  canvas.id = 'gl-canvas';
  canvas.dispatched = [];
  canvas.dispatchEvent = (event) => { canvas.dispatched.push(event); return true; };
  const lookup = doc.getElementById;
  doc.getElementById = (id) => (id === 'gl-canvas' ? canvas : lookup(id));
  
  const winDispatched = [];
  const win = {
    addEventListener(evt, fn) { (this.listeners = this.listeners || {})[evt] = (this.listeners[evt] || []).concat(fn); },
    removeEventListener(evt, fn) { if (this.listeners && this.listeners[evt]) this.listeners[evt] = this.listeners[evt].filter(f => f !== fn); },
    dispatchEvent(event) { winDispatched.push(event); return true; },
    winDispatched,
  };
  globalThis.document = doc;
  globalThis.window = win;
  return {
    doc,
    canvas,
    win,
    restore() {
      globalThis.document = previousDoc;
      globalThis.window = previousWin;
    },
  };
}

function fixture(extra = {}) {
  const state = previewOrdnanceState();
  Object.assign(state, extra);
  state.entities.get(1).data.defId = 'ship_kestrel';
  return state;
}

const SLOT_OF = { Pull: '1', Shove: '2', Pin: '3', Bomb: '4', Plow: '5', Line: '6', Gather: '7', Cloak: '8' };
const socketOf = (root, name) => findAll(root, (n) => n.getAttribute && (n.getAttribute('data-group') === name || n.getAttribute('data-slot') === SLOT_OF[name]))[0];

test('readOrdnanceModel never treats raw power input as accepted fire', () => {
  const state = fixture({
    input: {
      actions: {
        pull: { pressed: true },
        shove: { held: true },
        pin: { pressed: false },
      },
    },
  });

  const ordnance = readOrdnanceModel(state, null, undefined, { held: 'shove' });
  assert.notEqual(ordnance['1'].active, true, 'a press alone does not activate Pull');
  assert.notEqual(ordnance['1'].firing, true, 'no accepted outcome yet');
  assert.notEqual(ordnance['2'].active, true, 'holding the Shove key does not sustain its pulse');
  assert.notEqual(ordnance['2'].held, true, 'Shove never asks the player to hold a preview');
  assert.notEqual(ordnance['3'].active, true, 'Slot 3 (Pin) is not active when unpressed');
});

test('an explicitly unbound Rig socket cannot dispatch a fallback number key or fake activation', () => {
  const t = installDom();
  const state = fixture();
  state.settings = { controls: { bindings: { rig: [] } } };
  let mounted;
  try {
    const root = t.doc.createElement('div');
    mounted = mountOrreryCluster(root, state, {});
    const player = state.entities.get(state.playerId);
    mounted.update(state, player, true);
    socketOf(root, 'Plow').click();
    assert.equal(t.win.winDispatched.length, 0, 'unbound means no synthetic Digit5 fallback');
    mounted.update(state, player, true);
    const rig = socketOf(root, 'Plow');
    assert.doesNotMatch(rig.className, /is-active|is-firing/);
    assert.equal(rig.getAttribute('aria-pressed'), 'false');
    assert.match(rig.getAttribute('data-why'), /Bind Plow in Settings/);
    assert.equal(findAll(rig, n => n.tagName === 'b')[0]?.textContent, '');
  } finally { mounted?.dispose(); t.restore(); }
});

test('flightCluster assigns active/held/firing classes, aria-pressed, and dynamic aria-labels', () => {
  const t = installDom();
  const state = fixture({
    input: {
      actions: {
        pull: { pressed: true },
      },
    },
  });

  try {
    const root = t.doc.createElement('div');
    const bus = createBus();
    const mounted = mountOrreryCluster(root, state, { bus });
    const player = state.entities.get(state.playerId);
    mounted.update(state, player, true);
    assert.doesNotMatch(socketOf(root, 'Pull').className, /is-firing/);
    bus.emit('presentation:powerOutcome', { power: 'pull', ownerId: player.id, result: 'hit', accepted: true });
    mounted.update(state, player, false);

    const pullSocket = socketOf(root, 'Pull');
    assert.ok(pullSocket, 'Pull socket exists');
    assert.match(pullSocket.className, /is-active/, 'Pull socket has .is-active class');
    assert.match(pullSocket.className, /is-firing/, 'Pull socket has .is-firing class');
    assert.equal(pullSocket.getAttribute('aria-pressed'), 'true', 'Pull socket has aria-pressed="true"');
    assert.equal(pullSocket.getAttribute('role'), 'button', 'Pull socket has role="button"');
    assert.equal(pullSocket.getAttribute('tabindex'), '0', 'Pull socket has tabindex="0"');
    assert.match(pullSocket.getAttribute('aria-label'), /^Activating\./, 'Aria-label dynamically indicates activation');
    
    // Check that pin is not active and not armed
    const pinSocket = socketOf(root, 'Pin');
    assert.ok(pinSocket, 'Pin socket exists');
    assert.doesNotMatch(pinSocket.className, /is-active/, 'Pin socket does not have .is-active class');
    assert.equal(pinSocket.getAttribute('aria-pressed'), 'false', 'Pin socket has aria-pressed="false"');

    mounted.dispose();
  } finally {
    t.restore();
  }
});

test('interactive power activation: clicking socket dispatches synthetic keyboard event', () => {
  const t = installDom();
  const state = fixture();

  try {
    const root = t.doc.createElement('div');
    const mounted = mountOrreryCluster(root, state, {});
    const player = state.entities.get(state.playerId);
    mounted.update(state, player, true);

    const pullSocket = socketOf(root, 'Pull');
    assert.ok(pullSocket, 'Pull socket exists');

    // Trigger click on socket
    pullSocket.click();
    mounted.update(state, player, true);
    assert.doesNotMatch(pullSocket.className, /is-firing/, 'dispatch is not confirmation');

    // Verify window received dispatched keydown event for Digit1 or pull
    assert.ok(t.win.winDispatched.length > 0, 'Window received at least one dispatched keyboard event');
    const keydownEvt = t.win.winDispatched.find(e => e.type === 'keydown');
    assert.ok(keydownEvt, 'Dispatched event is a keydown event');
    assert.ok(keydownEvt.code === 'Digit1', 'Dispatched event targets Digit1');

    mounted.dispose();
  } finally {
    t.restore();
  }
});

test('interactive power activation: pressing Enter on focused socket activates power', () => {
  const t = installDom();
  const state = fixture();

  try {
    const root = t.doc.createElement('div');
    const mounted = mountOrreryCluster(root, state, {});
    const player = state.entities.get(state.playerId);
    mounted.update(state, player, true);

    const shoveSocket = socketOf(root, 'Shove');
    assert.ok(shoveSocket, 'Shove socket exists');

    // Trigger Enter keydown
    const keyListeners = shoveSocket.listeners.keydown || [];
    assert.ok(keyListeners.length > 0, 'Socket has keydown listener');
    let prevented = false;
    for (const fn of keyListeners) {
      fn({ key: 'Enter', preventDefault() { prevented = true; } });
    }
    assert.equal(prevented, true, 'Enter key default was prevented');

    // Verify window received keydown event for Shove (Digit2)
    const keydownEvt = t.win.winDispatched.find(e => e.type === 'keydown');
    assert.ok(keydownEvt, 'Dispatched event is a keydown event');
    assert.ok(keydownEvt.code === 'Digit2', 'Dispatched event targets Digit2');

    mounted.dispose();
  } finally {
    t.restore();
  }
});

test('miss, immunity and cooldown cancel the flash and give distinct captions', () => {
  const t = installDom();
  const state = fixture();
  const bus = createBus();
  const root = t.doc.createElement('div');
  const mounted = mountOrreryCluster(root, state, { bus });
  const player = state.entities.get(state.playerId);
  try {
    mounted.update(state, player, true);
    const send = (result, accepted) => {
      bus.emit('presentation:powerOutcome', { ownerId: player.id, power: 'shove', result, accepted });
      mounted.update(state, player, false);
    };
    send('hit', true);
    assert.match(socketOf(root, 'Shove').className, /is-firing/);
    for (const [reason, label] of [['miss', 'Miss'], ['immune', 'Immune'], ['cooldown', 'Recharging']]) {
      send(reason, false);
      assert.doesNotMatch(socketOf(root, 'Shove').className, /is-firing/);
      assert.ok(findAll(root, n => n.textContent === label).length, label);
    }
  } finally { mounted.dispose(); t.restore(); }
});

test('a dry Bomb only speaks on request, names the live supply, and retires on refill or recovery', () => {
  const t = installDom();
  const state = fixture();
  const player = state.entities.get(state.playerId);
  player.hull = player.hullMax = 100;
  state.entityList = [player];
  state.player.cargo.items.cmdty_impulse_charge = 0;
  state.bombs.rack.cells[0].count = 0;
  const bus = createBus(), toasts = [];
  bus.on('toast', p => toasts.push(p));
  const root = t.doc.createElement('div');
  const mounted = mountOrreryCluster(root, state, { bus });
  const caption = () => findAll(root, n => n.className === 'orr-visor__caption-text')[0].textContent;
  const update = () => mounted.update(state, player, true);
  const send = (result, readyAt = null) => {
    state.tick++;
    powerOutcome(bus, state, 'bomb', result, { readyAt });
    update();
  };
  try {
    update();
    assert.equal(caption(), '');
    send('empty');
    assert.match(caption(), /rearm at Shipworks/);
    assert.equal(findAll(root, n => n.className === 'orr-cluster__next')[0].hidden, true);
    state.bombs.rack.cells = [null];
    send('empty');
    assert.match(caption(), /No impulse charges.*market/);
    state.run = { kind: 'survival', ruleset: 'swarm', phase: 'active', wave: 6 };
    bus.emit('run:started', state.run);
    assert.equal(caption(), '');
    send('empty');
    assert.match(caption(), /No charges.*next round/);
    assert.match(readOrdnanceModel(state)['4'].tip, /next round/);
    assert.notEqual(readOrdnanceModel(state)['4'].hidden, true, 'a replenishable Swarm slot stays reachable');
    state.player.cargo.items.cmdty_impulse_charge = 3;
    state.tick++;
    update();
    assert.equal(caption(), '', 'the refill ends the warning');
    send('cooldown', state.simTime + .15);
    assert.equal(caption(), 'Recharging');
    state.simTime += .15;
    update();
    assert.equal(caption(), '', 'an expired cooldown never masks a ready power');
    send('thrown');
    send('full');
    assert.match(caption(), /Too many active/);
    send('thrown');
    assert.doesNotMatch(caption(), /Too many active/, 'success ends a prior refusal even once the lesson is spent');
    assert.deepEqual(toasts, []);
    t.doc.documentElement.dataset.sfMobileFlight = '1';
    state.player.cargo.items.cmdty_impulse_charge = 0;
    send('empty');
    assert.equal(toasts.length, 1, 'the hidden desktop visor yields to one touch notice');
    assert.match(toasts[0].text, /next round/);
    assert.equal(admitReceipt({ ...toasts[0], combat: true, state }).admit, true);
    for (const power of ['shove', 'pull', 'pin']) {
      state.tick++;
      powerOutcome(bus, state, power, 'cooldown', { readyAt: state.simTime + .75 });
      const notice = toasts.at(-1);
      assert.equal(notice.text, power[0].toUpperCase() + power.slice(1) + ' · Recharging');
      assert.equal(notice.ttl, .75, 'a short cooldown should not linger on touch');
    }
    assert.equal(toasts.length, 4);
  } finally { mounted.dispose(); t.restore(); }
});

test('accessibility & styling: cluster CSS contains power colors, high-contrast, and reduced-motion rules', () => {
  const t = installDom();
  const state = fixture();

  try {
    const root = t.doc.createElement('div');
    const mounted = mountOrreryCluster(root, state, {});
    
    // Find injected style element
    const styleEl = findAll(t.doc.head, (n) => n.tagName === 'style' && n.id === 'sf-orrery-cluster-style')[0];
    assert.ok(styleEl, 'Flight cluster style element is injected');
    const css = styleEl.textContent;

    assert.match(css, /\[data-power="pull"\]/, 'CSS defines pull power identity color');
    assert.match(css, /\[data-power="shove"\]/, 'CSS defines shove power identity color');
    assert.match(css, /\[data-power="bomb"\]/, 'CSS defines bomb power identity color');
    assert.match(css, /\.orr-cluster__key\.is-active/, 'CSS defines active socket glow & styling');
    assert.match(css, /\.orr-cluster__key\.is-firing/, 'CSS defines firing socket animation');
    assert.match(css, /@media \(forced-colors: active\)/, 'CSS defines forced-colors high contrast support');
    assert.match(css, /html\.sf-reduce-motion/, 'CSS defines reduced motion fallback');

    mounted.dispose();
  } finally {
    t.restore();
  }
});
