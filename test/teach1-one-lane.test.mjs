// TEACH-1 — one teaching lane for both doors (lane 2 queue, 2026-12-05).
//
// The rule: the Swarm teaching lane is the ONLY teaching owner. Adventure's first-use hints
// (hud:firstUse, emitted by onboarding and the tether heads after their once-per-save
// player.hints gate) feed the same one-card margin lane instead of the hud.js floating string
// and toast fallback that used to race it. Seen cards persist: the sim marks player.hints[key]
// at speak time and the save restore shallow-merges the hints bag over fresh defaults, so a
// save round trip keeps them and an old save missing the bag still loads.
//
// Run: node --test test/teach1-one-lane.test.mjs
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  mountSwarmTeaching,
  liveTeachingCardIds,
  resetSwarmTeachingSession,
} from '../src/ui/swarmTeaching.js';

// A doc shaped for the lane's host, copied from test/swarm-one-teaching-card.test.mjs.
function installDom() {
  class El {
    constructor(tag = 'div') {
      this.tagName = String(tag).toUpperCase();
      this.children = [];
      this.parentNode = null;
      this.id = '';
      this._className = '';
      this.textContent = '';
      this.attributes = new Map();
      this.listeners = new Map();
      this.nodeType = 1;
      this.dataset = {};
      this.hidden = false;
      this.style = { setProperty() {}, removeProperty() {} };
      const names = () => this._className.split(/\s+/).filter(Boolean);
      this.classList = {
        add: (...vs) => { const s = new Set(names()); vs.forEach((v) => v && s.add(v)); this._className = [...s].join(' '); },
        remove: (...vs) => { const d = new Set(vs); this._className = names().filter((n) => !d.has(n)).join(' '); },
        toggle: (v, force) => {
          const on = force === undefined ? !names().includes(v) : !!force;
          if (on) this.classList.add(v); else this.classList.remove(v);
          return on;
        },
        contains: (v) => names().includes(v),
      };
    }
    get className() { return this._className; }
    set className(v) { this._className = String(v); }
    get isConnected() {
      for (let n = this; n; n = n.parentNode) if (n === doc.documentElement) return true;
      return false;
    }
    setAttribute(k, v) { this.attributes.set(k, String(v)); }
    getAttribute(k) { return this.attributes.has(k) ? this.attributes.get(k) : null; }
    hasAttribute(k) { return this.attributes.has(k); }
    removeAttribute(k) { this.attributes.delete(k); }
    appendChild(child) {
      if (child.parentNode) child.parentNode.removeChild(child);
      child.parentNode = this;
      this.children.push(child);
      return child;
    }
    append(...nodes) { nodes.forEach((n) => this.appendChild(n)); }
    removeChild(child) {
      this.children = this.children.filter((c) => c !== child);
      child.parentNode = null;
      return child;
    }
    remove() { if (this.parentNode) this.parentNode.removeChild(this); }
    insertBefore(child, ref) {
      if (child.parentNode) child.parentNode.removeChild(child);
      child.parentNode = this;
      const at = ref ? this.children.indexOf(ref) : -1;
      if (at < 0) this.children.push(child); else this.children.splice(at, 0, child);
      return child;
    }
    addEventListener(type, fn) { (this.listeners.get(type) || this.listeners.set(type, []).get(type)).push(fn); }
    removeEventListener() {}
    contains(node) { for (let n = node; n; n = n.parentNode) if (n === this) return true; return false; }
    get firstElementChild() { return this.children[0] || null; }
    querySelector() { return null; }
    querySelectorAll() { return []; }
    getBoundingClientRect() { return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 100, height: 20 }; }
  }
  const documentElement = new El('html');
  const body = new El('body');
  const uiRoot = new El('div'); uiRoot.id = 'ui-root';
  const hud = new El('div'); hud.id = 'hud';
  documentElement.appendChild(body);
  body.appendChild(uiRoot);
  uiRoot.appendChild(hud);
  const head = new El('head');
  documentElement.appendChild(head);
  const doc = {
    documentElement,
    body,
    head,
    createElement: (tag) => new El(tag),
    addEventListener() {},
    removeEventListener() {},
    getElementById: (id) => {
      const walk = (el) => {
        if (el.id === id) return el;
        for (const c of el.children) { const hit = walk(c); if (hit) return hit; }
        return null;
      };
      return walk(documentElement);
    },
  };
  const saved = {
    document: globalThis.document,
    raf: globalThis.requestAnimationFrame,
    caf: globalThis.cancelAnimationFrame,
  };
  globalThis.document = doc;
  globalThis.requestAnimationFrame = () => 1;
  globalThis.cancelAnimationFrame = () => {};
  return {
    doc,
    restore() {
      if (saved.document === undefined) delete globalThis.document; else globalThis.document = saved.document;
      if (saved.raf === undefined) delete globalThis.requestAnimationFrame; else globalThis.requestAnimationFrame = saved.raf;
      if (saved.caf === undefined) delete globalThis.cancelAnimationFrame; else globalThis.cancelAnimationFrame = saved.caf;
    },
  };
}


function createBus() {
  const handlers = new Map();
  return {
    on(name, fn) { if (!handlers.has(name)) handlers.set(name, []); handlers.get(name).push(fn); return () => {}; },
    emit(name, payload) { for (const fn of handlers.get(name) || []) fn(payload); },
    count(name) { return (handlers.get(name) || []).length; },
  };
}

test('the lane subscribes to hud:firstUse and queues Adventure first-use hints in offer order', () => {
  const dom = installDom();
  try {
    resetSwarmTeachingSession();
    const bus = createBus();
    mountSwarmTeaching({ bus, state: { playerId: 1, entities: { get: () => null }, simTime: 0 } });
    assert.ok(bus.count('hud:firstUse') > 0, 'no hud:firstUse subscription on the lane');
    bus.emit('hud:firstUse', { verbId: 'cargo', text: 'Cargo aboard.', entityId: null });
    bus.emit('hud:firstUse', { verbId: 'firstGate', text: 'Gates jump you between sectors.', entityId: null });
    assert.deepEqual(liveTeachingCardIds(), ['firstuse:cargo', 'firstuse:firstGate']);
  } finally {
    resetSwarmTeachingSession();
    dom.restore();
  }
});

test('a hud:firstUse without verb or text never enters the queue', () => {
  const dom = installDom();
  try {
    resetSwarmTeachingSession();
    const bus = createBus();
    mountSwarmTeaching({ bus, state: { playerId: 1, entities: { get: () => null }, simTime: 0 } });
    bus.emit('hud:firstUse', null);
    bus.emit('hud:firstUse', { verbId: '', text: 'no verb' });
    bus.emit('hud:firstUse', { verbId: 'x', text: '' });
    assert.deepEqual(liveTeachingCardIds(), []);
  } finally {
    resetSwarmTeachingSession();
    dom.restore();
  }
});
