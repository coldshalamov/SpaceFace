import { primeCoreRows } from './helpers/primeCoreRows.js';
import assert from 'node:assert/strict';
import test from 'node:test';
import { onboarding } from '../src/systems/onboarding.js';
import { telekinesis } from '../src/systems/telekinesis.js';
import { createTimeEffects } from '../src/core/timeEffects.js';
import { tickSelection } from '../src/combat/targetSelect.js';
import { mountSwarmTeaching, resetSwarmTeachingSession } from '../src/ui/swarmTeaching.js';
import { setPromptDevice } from '../src/ui/bindings.js';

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

// A synchronous bus with the same on/emit contract the real one has.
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
  };
}


function setup(device = 'kbm') {
  resetSwarmTeachingSession(); setPromptDevice(device);
  const env = installDom(); const bus = createBus();
  const player = { id: 1, type: 'ship', team: 1, alive: true, pos: { x: 0, z: 0 }, data: {} };
  const enemy = { id: 9, type: 'ship', team: 3, alive: true, pos: { x: 120, z: 0 }, data: { ai: { huntPlayer: true } } };
  const state = { mode: 'flight', run: { kind: 'adventure' }, playerId: 1, tick: 0, simTime: 0,
    player: { targetId: null, targetKind: null, hints: {} }, entities: new Map([[1, player], [9, enemy]]),
    input: { selectEdges: [], aimWorld: { x: 120, z: 0 } }, settings: { controls: { bindings: null }, gameplay: {} }, ui: { screenStack: [] } };
  const lane = mountSwarmTeaching({ bus, state, ttlMs: 60000 });
  const teacher = Object.create(onboarding); teacher.bus = bus; teacher.state = state;
  return { env, bus, state, lane, teacher, close() { lane.destroy(); resetSwarmTeachingSession(); setPromptDevice('kbm'); env.restore(); } };
}

test('Adventure proximity and a player lock teach once, then the hold retires on the first real throw', () => {
  const h = setup();
  try {
    h.teacher.update(0.2, h.state);
    assert.equal(h.lane.visibleId(), 'firstuse:firstHostileLock');
    h.teacher.update(0.2, h.state);
    assert.deepEqual(h.lane.liveIds(), ['firstuse:firstHostileLock']);
    h.state.input.selectEdges = [{ kind: 'tab', x: 120, z: 0 }]; tickSelection(h.state);
    h.teacher.update(0.2, h.state);
    assert.deepEqual(h.lane.liveIds(), [], 'an unavailable power is not taught');
    h.state.player.pilot = { nodes: ['conjurer_telekinesis'] };
    h.teacher.update(0.2, h.state);
    assert.equal(h.lane.visibleId(), 'firstuse:firstHostileBox');
    const system = Object.create(telekinesis);
    system.init({ state: h.state, bus: h.bus, helpers: {}, registry: null, timeEffects: createTimeEffects(h.state) });
    const all = [...h.state.entities.values()];
    h.state.entityList = all;
    h.state.entityIndex = { shipLike: all, ships: all, projectiles: [], wrecks: [] };
    for (const e of all) Object.assign(e, {
      occupantGeneration: e.id, collides: true, mass: 16, hull: 100, radius: 12, vel: { x: 0, z: 0 },
      physicsBody: { schemaVersion: 1, dynamic: true, mass: 16, radius: 12, inertiaY: 40, shape: 'ball', material: 'ship' },
    });
    const edge = (kind, pressed, x, z) => {
      h.state.tick++;
      h.state.simTime += 1 / 60;
      h.state.input.telekinesisEdges = [{ kind, pressed, x, z }];
      primeCoreRows(h.state);
      system.update(1 / 60, h.state);
    };
    edge('right', true, 80, -40);
    assert.equal(h.lane.visibleId(), 'firstuse:firstHostileBox', 'opening aim still needs throw guidance');
    edge('right', false, 160, 40);
    edge('left', true, 0, 0);
    edge('left', false, 100, 0);
    assert.deepEqual(h.state.player.telekinesis.lastCast.ids, [9]);
    assert.deepEqual(h.lane.liveIds(), []);
    resetSwarmTeachingSession(); h.teacher.update(0.2, h.state);
    assert.deepEqual(h.lane.liveIds(), [], 'saved hint flags prevent another offer');
  } finally { h.close(); }
});

test('pad lock lesson names the right-stick flick', () => {
  const h = setup('gamepad');
  try {
    h.teacher.update(0.2, h.state);
    const card = h.env.doc.getElementById('sf-teach-lane').children[0];
    assert.match(card.children.map((child) => child.textContent).join(' '), /LB.*flick.*right stick/i);
  } finally { h.close(); }
});
