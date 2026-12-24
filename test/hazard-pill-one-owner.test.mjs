// FX-HAZARD-PILL-ONE-OWNER — the hazard pill has one owner: the hazard:enter/
// hazard:exit presence edges. Two overlapping same-type zones hold the pill until
// the last one lets go, through both doors (sector zones from world.js, machinery
// zones with ids from environmentalMachinery.js). The deleted hazard:changed
// listener used to clear the pill while another zone still held the player.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createAlerts } from '../src/ui/alerts.js';

class FakeElement {
  constructor(tagName = 'div') {
    this.tagName = String(tagName).toUpperCase();
    this.children = [];
    this.parentNode = null;
    this.className = '';
    this.attributes = new Map();
    this.listeners = new Map();
    this.dataset = {};
    this.textContent = '';
    this.hidden = false;
    this.style = { setProperty: () => {}, removeProperty: () => {} };
  }
  setAttribute(k, v) { this.attributes.set(k, String(v)); }
  getAttribute(k) { return this.attributes.get(k) ?? null; }
  removeAttribute(k) { this.attributes.delete(k); }
  getAttributeNames() { return [...this.attributes.keys()]; }
  appendChild(child) {
    if (child.parentNode) child.parentNode.removeChild(child);
    child.parentNode = this;
    this.children.push(child);
    return child;
  }
  append(...nodes) { nodes.forEach((n) => this.appendChild(n)); }
  prepend(child) {
    if (child.parentNode) child.parentNode.removeChild(child);
    child.parentNode = this;
    this.children.unshift(child);
    return child;
  }
  removeChild(child) {
    this.children = this.children.filter((c) => c !== child);
    child.parentNode = null;
    return child;
  }
  addEventListener(type, fn) {
    if (!this.listeners.has(type)) this.listeners.set(type, []);
    this.listeners.get(type).push(fn);
  }
  removeEventListener() {}
  querySelectorAll() { return []; }
  querySelector() { return null; }
  get firstElementChild() { return this.children[0] || null; }
  get firstChild() { return this.children[0] || null; }
  get childElementCount() { return this.children.length; }
  remove() { if (this.parentNode) this.parentNode.removeChild(this); }
  replaceChildren(...nodes) {
    for (const c of [...this.children]) this.removeChild(c);
    nodes.forEach((n) => this.appendChild(n));
  }
}

function createBus() {
  const handlers = new Map();
  return {
    on(name, fn) {
      if (!handlers.has(name)) handlers.set(name, []);
      handlers.get(name).push(fn);
      return () => {
        const list = handlers.get(name);
        const at = list.indexOf(fn);
        if (at >= 0) list.splice(at, 1);
      };
    },
    emit(name, payload) { for (const fn of handlers.get(name) || []) fn(payload); },
    clear() { handlers.clear(); },
  };
}

function fixture(t, hazards) {
  const root = new FakeElement('div');
  const doc = {
    getElementById: (id) => (id === 'alerts' ? root : null),
    createElement: (tag) => new FakeElement(tag),
    createElementNS: (_ns, tag) => new FakeElement(tag),
    documentElement: { classList: { contains: () => false } },
    querySelectorAll: () => [],
    querySelector: () => null,
    addEventListener: () => {},
    removeEventListener: () => {},
  };
  const previous = globalThis.document;
  globalThis.document = doc;
  t.after(() => {
    if (previous === undefined) delete globalThis.document;
    else globalThis.document = previous;
  });
  const bus = createBus();
  const player = { id: 'p1', pos: { x: 0, z: 0 } };
  const state = {
    playerId: 'p1',
    entities: new Map([['p1', player]]),
    world: { activeSector: { hazards } },
    settings: {},
  };
  const host = createAlerts({ bus, state });
  t.after(() => { try { host.tick?.(0); } catch { /* dispose best-effort */ } bus.clear(); });
  const pillText = () => {
    let found = null;
    const walk = (el) => {
      if (el.hidden === false && el.textContent && el.textContent.includes('FIELD')) found = el.textContent;
      for (const child of el.children) walk(child);
    };
    walk(root);
    return found;
  };
  return { bus, player, pillText };
}

const RADIATION_A = { type: 'radiation', center: { x: 0, z: 0 }, radius: 100 };
const RADIATION_B = { type: 'radiation', center: { x: 500, z: 0 }, radius: 100 };

test('sector door: leaving one of two same-type zones keeps the pill; leaving the last clears it', (t) => {
  const f = fixture(t, [RADIATION_A, RADIATION_B]);
  f.player.pos = { x: 0, z: 0 };
  f.bus.emit('hazard:enter', { entityId: 'p1', zoneType: 'radiation' });
  assert.match(f.pillText() || '', /RADIATION FIELD/, 'entry raises the pill');
  // Still inside zone B when zone A's edge exits: the pill stays.
  f.player.pos = { x: 500, z: 0 };
  f.bus.emit('hazard:exit', { entityId: 'p1', zoneType: 'radiation' });
  assert.match(f.pillText() || '', /RADIATION FIELD/, 'one zone still holds the player: pill stays');
  f.player.pos = { x: 900, z: 0 };
  f.bus.emit('hazard:exit', { entityId: 'p1', zoneType: 'radiation' });
  assert.equal(f.pillText(), null, 'the last zone let go: pill clears');
});

test('machinery door: two same-type machine zones hold until the last exit', (t) => {
  const f = fixture(t, []);
  f.bus.emit('hazard:enter', { entityId: 'p1', zoneType: 'radiation', zoneId: 'mill-1', siteId: 'site-1' });
  assert.match(f.pillText() || '', /RADIATION FIELD/);
  f.bus.emit('hazard:enter', { entityId: 'p1', zoneType: 'radiation', zoneId: 'mill-2', siteId: 'site-1' });
  f.bus.emit('hazard:exit', { entityId: 'p1', zoneType: 'radiation', zoneId: 'mill-1', siteId: 'site-1' });
  assert.match(f.pillText() || '', /RADIATION FIELD/, 'mill-2 still holds: pill stays');
  f.bus.emit('hazard:exit', { entityId: 'p1', zoneType: 'radiation', zoneId: 'mill-2', siteId: 'site-1' });
  assert.equal(f.pillText(), null, 'both machines let go: pill clears');
});

test('mixed doors: a machinery exit does not clear a pill a sector zone still holds', (t) => {
  const f = fixture(t, [RADIATION_A]);
  f.player.pos = { x: 0, z: 0 };
  f.bus.emit('hazard:enter', { entityId: 'p1', zoneType: 'radiation' });
  f.bus.emit('hazard:enter', { entityId: 'p1', zoneType: 'radiation', zoneId: 'mill-1', siteId: 'site-1' });
  f.bus.emit('hazard:exit', { entityId: 'p1', zoneType: 'radiation', zoneId: 'mill-1', siteId: 'site-1' });
  assert.match(f.pillText() || '', /RADIATION FIELD/, 'the sector zone still holds: pill stays');
  f.player.pos = { x: 900, z: 0 };
  f.bus.emit('hazard:exit', { entityId: 'p1', zoneType: 'radiation' });
  assert.equal(f.pillText(), null);
});

test('hazard:changed no longer drives the pill, and other hulls never raise it', (t) => {
  const f = fixture(t, [RADIATION_A]);
  f.bus.emit('hazard:changed', { entityId: 'p1', zoneType: 'radiation', phase: 'enter' });
  assert.equal(f.pillText(), null, 'the deleted changed path raises nothing');
  f.bus.emit('hazard:enter', { entityId: 'p1', zoneType: 'radiation' });
  assert.match(f.pillText() || '', /RADIATION FIELD/);
  f.bus.emit('hazard:changed', { entityId: 'p1', zoneType: 'radiation', phase: 'exit' });
  assert.match(f.pillText() || '', /RADIATION FIELD/, 'a changed exit cannot clear a presence hold');
  f.bus.emit('hazard:enter', { entityId: 'someone-else', zoneType: 'nebula' });
  assert.doesNotMatch(f.pillText() || '', /NEBULA/);
  f.player.pos = { x: 900, z: 0 };
  f.bus.emit('hazard:exit', { entityId: 'p1', zoneType: 'radiation' });
  assert.equal(f.pillText(), null);
});
