// X3 — Adventure glass at the presenters. The policy tests are in adventure-glass.test.mjs;
// these drive the real presenters and read what they would actually draw in ordinary flight.
import test from 'node:test';
import assert from 'node:assert/strict';

import { createBus } from '../src/core/eventBus.js';
import { setReceiptPresenter } from '../src/core/receiptPresenter.js';
import { admitReceipt } from '../src/ui/hudAttention.js';
import { attentionAdmits, isAdventureFlight } from '../src/ui/attentionGlass.js';
import { masslineHud, releaseVerdictCopy } from '../src/ui/masslineHud.js';
import { createDiscoveryPlate } from '../src/ui/discoveryPlate.js';
import { createComms } from '../src/ui/comms.js';
import { mountOrreryCluster, readClusterModel } from '../src/ui/orrery/hudAdapter.js';
import { previewOrdnanceState } from './fixtures/previewOrdnanceState.mjs';

/** A small DOM stub: enough for the presenters' own subtrees and their injected style sheets. */
function makeDom() {
  const make = (tagName = 'div') => {
    const node = {
      tagName: String(tagName).toUpperCase(),
      id: '',
      className: '',
      textContent: '',
      innerHTML: '',
      hidden: false,
      isConnected: true,
      children: [],
      parentNode: null,
      dataset: {},
      attributes: {},
      listeners: {},
      style: { setProperty(name, value) { this[name] = value; } },
      get childNodes() { return this.children; },
      get firstChild() { return this.children[0] || null; },
      appendChild(child) {
        if (!child) return child;
        if (child.parentNode) child.parentNode.removeChild(child);
        child.parentNode = this;
        this.children.push(child);
        return child;
      },
      insertBefore(child, ref) {
        child.parentNode = this;
        const i = ref ? this.children.indexOf(ref) : -1;
        if (i < 0) this.children.push(child); else this.children.splice(i, 0, child);
        return child;
      },
      append(...kids) { for (const kid of kids) this.appendChild(kid); },
      // masslineHud.bracketWordSize builds its kbd + separator + verb with replaceChildren
      // (22c0661ccd8); a real element reports the joined words as its
      // textContent, so the stub does the same or the bracket read below sees ''.
      replaceChildren(...kids) {
        for (const child of [...this.children]) this.removeChild(child);
        for (const kid of kids) this.appendChild(kid);
        this.textContent = this.children.map((child) => child.textContent || '').join('');
      },
      prepend(child) { return this.insertBefore(child, this.children[0] || null); },
      removeChild(child) {
        this.children = this.children.filter((entry) => entry !== child);
        child.parentNode = null;
        return child;
      },
      remove() { if (this.parentNode) this.parentNode.removeChild(this); },
      setAttribute(name, value) {
        this.attributes[name] = String(value);
        if (name === 'id') this.id = String(value);
        if (name === 'class') this.className = String(value);
        if (name === 'hidden') this.hidden = true;
      },
      getAttribute(name) { return this.attributes[name] ?? null; },
      removeAttribute(name) { delete this.attributes[name]; },
      hasAttribute(name) { return Object.hasOwn(this.attributes, name); },
      addEventListener(name, fn) { (this.listeners[name] = this.listeners[name] || []).push(fn); },
      removeEventListener(name, fn) {
        this.listeners[name] = (this.listeners[name] || []).filter((entry) => entry !== fn);
      },
      dispatchEvent(event) {
        for (const fn of this.listeners[event && event.type] || []) fn(event);
        return true;
      },
      // The context wheel (G18-02) builds its dial with insertAdjacentHTML; these presenter tests only need it to exist.
      insertAdjacentHTML(_where, html) { this.innerHTML = (this.innerHTML || '') + String(html); },
      querySelector() { return make('div'); },
      querySelectorAll() { return []; },
      closest() { return null; },
      getBoundingClientRect() { return { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 }; },
      focus() {},
      click() { for (const fn of this.listeners.click || []) fn({ target: this, preventDefault() {}, stopPropagation() {} }); },
    };
    node.classList = {
      add(...names) { node.className = [...node.className.split(/\s+/), ...names].filter(Boolean).join(' '); },
      remove(...names) { node.className = node.className.split(/\s+/).filter((n) => n && !names.includes(n)).join(' '); },
      toggle(name, force) {
        const has = node.className.split(/\s+/).includes(name);
        const want = force === undefined ? !has : !!force;
        if (want && !has) node.classList.add(name);
        if (!want && has) node.classList.remove(name);
        return want;
      },
      contains(name) { return node.className.split(/\s+/).includes(name); },
    };
    return node;
  };

  const head = make('head');
  const body = make('body');
  const html = make('html');
  const uiRoot = make('div');
  uiRoot.id = 'ui-root';
  const hud = make('div');
  hud.id = 'hud';
  body.appendChild(hud);
  body.appendChild(uiRoot);

  const doc = {
    head,
    body,
    documentElement: html,
    activeElement: body,
    createElement: make,
    createElementNS: (_namespace, tagName) => make(tagName),
    createDocumentFragment: () => make('fragment'),
    getElementById(id) {
      const visit = (node) => {
        if (!node) return null;
        if (node.id === id) return node;
        for (const child of node.children || []) {
          const found = visit(child);
          if (found) return found;
        }
        return null;
      };
      return visit(head) || visit(body);
    },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    addEventListener() {},
    removeEventListener() {},
  };
  uiRoot.ownerDocument = doc;
  body.ownerDocument = doc;
  head.ownerDocument = doc;
  return doc;
}

function installDom() {
  const previous = globalThis.document;
  const previousRaf = globalThis.requestAnimationFrame;
  const previousCancel = globalThis.cancelAnimationFrame;
  const doc = makeDom();
  globalThis.document = doc;
  // The comms feed paints its arrival class on the next frame; the test reads the subtree, not
  // the transition, so a parked stub is enough and keeps the case synchronous.
  globalThis.requestAnimationFrame = () => 0;
  globalThis.cancelAnimationFrame = () => {};
  return {
    doc,
    restore() {
      if (previous === undefined) delete globalThis.document; else globalThis.document = previous;
      if (previousRaf === undefined) delete globalThis.requestAnimationFrame;
      else globalThis.requestAnimationFrame = previousRaf;
      if (previousCancel === undefined) delete globalThis.cancelAnimationFrame;
      else globalThis.cancelAnimationFrame = previousCancel;
    },
  };
}

/** Every string a player would see: hidden subtrees (display/visibility/hidden/is-quiet) drop out. */
function visibleText(node, out = []) {
  if (!node) return out;
  if (node.hidden === true) return out;
  const style = node.style || {};
  if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') return out;
  if (node.classList && node.classList.contains('is-quiet')) return out;
  if (typeof node.textContent === 'string' && node.textContent) out.push(node.textContent);
  for (const child of node.children || []) visibleText(child, out);
  return out;
}

function findAll(node, pred, out = []) {
  if (!node) return out;
  if (pred(node)) out.push(node);
  for (const child of node.children || []) findAll(child, pred, out);
  return out;
}

const adventure = (extra = {}) => ({
  mode: 'flight', run: null, ui: {}, simTime: 10, tick: 600, playerId: 1,
  player: { tether: { active: false } },
  entities: { get: () => null },
  ...extra,
});

test('Adventure flight: the Cluster keeps the beam and one weight word — the Line speaks one grammar, director 2026-11-23', () => {
  const t = installDom();
  const state = previewOrdnanceState();
  const rock = {
    id: 77, alive: true, type: 'asteroid', pos: { x: 120, z: 60 }, vel: { x: 0, z: 0 },
    radius: 12, mass: 432, data: {},
  };
  state.entities.set(rock.id, rock);
  state.player.tether = { active: true, targetId: rock.id, phase: 'loaded', load: 0.62, strain: 0.45 };
  const player = state.entities.get(state.playerId);
  player.mass = 18;
  const root = t.doc.createElement('div');
  const mounted = mountOrreryCluster(root, state, {});
  try {
    mounted.update(state, player, true);
    const payload = findAll(root, (n) => /orr-cluster__payload/.test(n.className || ''))[0];
    assert.ok(payload, 'the payload readout node still exists');
    assert.equal(payload.classList.contains('is-quiet'), false, 'Adventure shows the one weight word');
    const weight = findAll(payload, (n) => /orr-cluster__weight/.test(n.className || ''))[0];
    assert.equal(weight.textContent, 'Heavy');
    assert.doesNotMatch(weight.textContent, /on the line|STRAIN|Body|SELF-SLING|ALIGN|RELEASE|LET GO|\d+\s*T/i);
    assert.ok(findAll(root, (n) => /orr-cluster__pulse/.test(n.className || '')).length > 0);
    assert.equal(readClusterModel(state, player, { ordnance: {} }).tether.weight, 'Heavy');
    assert.equal(readClusterModel(state, player, { ordnance: {} }).quietTelemetry, false);

    const swarm = { ...state, run: { kind: 'survival', phase: 'active', ruleset: 'swarm' } };
    assert.equal(readClusterModel(swarm, player, { ordnance: {} }).quietTelemetry, true, 'Swarm hides the readout');
    assert.equal(readClusterModel({ ...state, ui: { mapOpen: true } }, player, { ordnance: {} }).quietTelemetry, false);
    assert.equal(readClusterModel({ ...state, ui: { docked: true } }, player, { ordnance: {} }).quietTelemetry, false);
  } finally {
    mounted.dispose();
    t.restore();
  }
});

for (const broke of [false, true]) test(broke ? 'Adventure flight reports a snapped line' : 'Adventure flight keeps a deliberate throw clear', () => {
  const t = installDom();
  const state = adventure({
    player: { tether: { active: false } },
    entities: new Map([[1, {
      id: 1, type: 'ship', alive: true, team: 0, pos: { x: 0, z: 0 }, vel: { x: 40, z: 0 },
      rot: 0, radius: 8, mass: 200, data: { combat: {}, weapons: [] },
    }]]),
    massline2: {},
    masslineReleaseVerdict: {
      broke, classification: broke ? 'messy' : 'clean', technique: 'swing', releasedAtApex: false,
      ride: { keptFraction: 0.84 }, targetId: null, untilSimTime: 20,
    },
  });
  const bus = createBus();
  const hud = Object.assign({}, masslineHud);
  try {
    hud.init({ state, bus, helpers: { worldToScreen: (p) => ({ x: p.x + 300, y: p.z + 200, onScreen: true }) } });
    hud.update(1 / 60, state);
    hud.paintSubmittedLineMark(state);
    const preview = findAll(t.doc.getElementById('sf-ml2'), (n) => n.classList && n.classList.contains('ml2-preview'))[0];
    assert.ok(preview);
    assert.equal(preview.style.display, broke ? 'block' : 'none');
    assert.equal(preview.textContent, broke ? 'BROKE' : '');
    // The detailed result is still available outside the flight display.
    assert.equal(releaseVerdictCopy({ classification: 'clean', ride: { keptFraction: 0.84 } }), 'CLEAN · KEPT 84%');
  } finally {
    hud.destroy();
    t.restore();
  }
});

test('Adventure flight marks the catch without a caption and keeps the weight cue accessible', () => {
  const t = installDom();
  const player = {
    id: 1, type: 'ship', alive: true, team: 0, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 },
    rot: 0, radius: 8, mass: 200, data: { combat: {}, weapons: [] },
  };
  const heavy = {
    id: 77, alive: true, type: 'asteroid', pos: { x: 120, z: 60 }, vel: { x: 0, z: 0 },
    radius: 12, mass: 2000, physicsBody: { mass: 2000 }, data: {},
  };
  const state = adventure({
    player: { tether: { active: false } },
    entities: new Map([[player.id, player], [heavy.id, heavy]]),
    massline2: {},
    masslineAcquisition: { id: 'acq-1', selected: { targetId: heavy.id, status: 'ready' } },
  });
  const bus = createBus();
  const hud = Object.assign({}, masslineHud);
  try {
    hud.init({ state, bus, helpers: { worldToScreen: (p) => ({ x: p.x + 300, y: p.z + 200, onScreen: true }) } });
    hud.update(1 / 60, state);
    hud.paintSubmittedLineMark(state);
    const bracket = findAll(t.doc.getElementById('sf-ml2'), (n) => n.classList && n.classList.contains('ml2-preview'))[0];
    assert.ok(bracket);
    assert.equal(bracket.textContent, '');
    assert.equal(bracket.style.display, 'none');
    const mark = findAll(t.doc.getElementById('sf-ml2'), (n) => n.classList?.contains('ml2-preview-mark'))[0];
    assert.equal(mark.style.display, 'block');
    assert.equal(mark.style.transform, 'translate3d(420px, 260px, 0)');
    assert.equal(mark.getAttribute('aria-hidden'), 'false');
    assert.equal(mark.getAttribute('aria-label'), 'F · ANCHOR');
  } finally {
    hud.destroy();
    t.restore();
  }
});

// SHIFT-17: a discovery plate tags its source, and the receipt lane now admits it in flight.
test('Adventure flight: a discovery plate receipt is admitted, not refused', () => {
  const t = installDom();
  const state = adventure({
    simTime: 90, // past the opening minute, when the glass carries only the objective and the verb
    input: {},
    player: { tether: { active: false } },
    entities: new Map([[1, { vel: { x: 0, z: 0 } }]]),
    world: { sectors: { belt: { name: 'Belt', pois: [{ id: 'vault', name: 'The Vault', type: 'site' }] } } },
  });
  const bus = createBus();
  const shown = [];
  const dispose = setReceiptPresenter((spec) => { shown.push(spec); return true; });
  const plate = createDiscoveryPlate({ bus, state });
  try {
    bus.emit('discovery:plateUnlocked', { sectorId: 'belt', poiId: 'vault' });
    plate.tick();
    assert.equal(shown.length, 1);
    assert.equal(shown[0].source, 'discovery');
    assert.equal(shown[0].channel, 'discovery');
    const flightReceipt = admitReceipt({
      text: shown[0].text, kind: shown[0].kind, channel: shown[0].channel, state,
    });
    assert.equal(flightReceipt.admit, true, 'SHIFT-17: the Adventure glass admits the discovery receipt');
    const stationState = { ...state, mode: 'station', ui: { docked: true } };
    assert.equal(admitReceipt({
      text: shown[0].text, kind: shown[0].kind, channel: shown[0].channel, state: stationState,
    }).admit, true, 'station keeps its own words');
  } finally {
    plate.destroy();
    dispose();
    t.restore();
  }
});

test('Adventure flight: the left-edge comms feed stays off; station still reads it', () => {
  const t = installDom();
  const bus = createBus();
  const state = adventure({ input: {}, settings: {}, nav: null, onboarding: null });
  const comms = createComms({ bus, state });
  try {
    bus.emit('comms:popup', { sender: 'CONVOY', text: 'Convoy needs escort.', category: 'chatter' });
    const feed = t.doc.getElementById('sf-comms');
    assert.ok(feed);
    assert.equal(feed.children.length, 0, 'no live feed entry in Adventure flight');

    state.mode = 'station';
    state.ui = { docked: true };
    bus.emit('comms:popup', { sender: 'CONVOY', text: 'Convoy needs escort.', category: 'chatter' });
    assert.equal(feed.children.length, 1, 'station keeps the narrative feed');
    assert.match(visibleText(feed).join(' '), /Convoy needs escort/);
  } finally {
    comms.destroy();
    t.restore();
  }
});

test('Adventure unknown sources and map-open flight do not filter or leak the wrong way', () => {
  const st = adventure();
  assert.equal(attentionAdmits(st, { source: 'rumor', text: 'A dockhand heard something.' }), false);
  assert.equal(attentionAdmits(st, { source: 'market', text: 'Ore is up two credits.' }), false);
  assert.equal(admitReceipt({ text: 'A rumor', kind: 'info', channel: 'rumor', state: st }).admit, false);

  const mapFlight = adventure({ ui: { mapOpen: true } });
  assert.equal(isAdventureFlight(mapFlight), false, 'the chart owns the screen');
  assert.equal(attentionAdmits(mapFlight, { source: 'rumor', text: 'A dockhand heard something.' }), true);
  assert.equal(admitReceipt({ text: 'Landmark charted', kind: 'landmark', state: mapFlight }).admit, true);

  const mapStack = adventure({ ui: { screenStack: ['galaxyMap'] } });
  assert.equal(isAdventureFlight(mapStack), false, 'the screen stack is the same map surface');
});
