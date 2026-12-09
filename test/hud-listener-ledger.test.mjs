// Every window/document listener the HUD adds is removed when the HUD goes:
// the real createHud, cargo bag and BaseScreen are built and torn down five
// times through their ordinary routes, and the live window-listener count
// must return to exactly what it was before the first build. A ledger on the
// fake window (and document) records live (target, type, handler) triples.
import test from 'node:test';
import assert from 'node:assert/strict';

import { createHud } from '../src/ui/hud.js';
import { createBus } from '../src/core/eventBus.js';
import { createCargoBag } from '../src/ui/cargoBag.js';
import { baseScreen } from '../src/ui/screens/base.js';
import { ownListener } from '../src/ui/kit/listeners.js';

// --- Production HUD DOM shim (mirrors test/hud-g-lag.test.mjs) ---
// --- Production HUD DOM shim (mirrors test/hud-contact-roster-keyed-rows.test.mjs) ---
class HudClassList {
  constructor(owner) { this.owner = owner; this.values = new Set(); }
  reset(value) { this.values = new Set(String(value || '').split(/\s+/).filter(Boolean)); }
  add(...values) { values.forEach((value) => this.values.add(value)); }
  remove(...values) { values.forEach((value) => this.values.delete(value)); }
  contains(value) { return this.values.has(value); }
  toggle(value, force) {
    const active = force === undefined ? !this.values.has(value) : !!force;
    if (active) this.values.add(value); else this.values.delete(value);
    return active;
  }
}

class HudStyle {
  setProperty(name, value) { this[name] = String(value); }
  removeProperty(name) { delete this[name]; }
}

class HudText {
  constructor(text) { this.nodeType = 3; this._text = text; this.parentNode = null; }
  get textContent() { return this._text; }
  set textContent(value) { this._text = String(value); }
}

class HudElement {
  constructor(document, tagName) {
    this.ownerDocument = document;
    this.tagName = String(tagName).toUpperCase();
    this.nodeType = 1;
    this.children = [];
    this.childNodes = this.children;
    this.parentNode = null;
    this.style = new HudStyle();
    this.dataset = {};
    this.attributes = new Map();
    this.classList = new HudClassList(this);
    this._className = '';
    this._innerHTML = '';
    this._listeners = new Map();
    this.id = '';
    this.hidden = false;
    this.isConnected = true;
    this.offsetWidth = 100;
    this.offsetHeight = 100;
  }

  get firstElementChild() {
    for (const child of this.children) {
      if (child.nodeType === 1) return child;
    }
    return null;
  }

  get className() { return this._className; }
  set className(value) { this._className = String(value || ''); this.classList.reset(this._className); }

  get innerHTML() { return this._innerHTML; }
  set innerHTML(value) {
    this._innerHTML = String(value || '');
    this.children.length = 0;
    parseMarkup(this, this._innerHTML);
  }

  get textContent() { return this.children.map((child) => child.textContent).join(''); }
  set textContent(value) {
    this._innerHTML = '';
    this.children.length = 0;
    if (value != null && String(value) !== '') this.appendChild(new HudText(String(value)));
  }

  appendChild(child) {
    if (!child) return null;
    if (child.parentNode) child.parentNode.removeChild(child);
    child.parentNode = this;
    this.children.push(child);
    return child;
  }

  // createHud places the objective-details disclosure with insertBefore (81df3d83c7).
  insertBefore(child, reference) {
    if (!child) return null;
    if (reference == null) return this.appendChild(child);
    let index = this.children.indexOf(reference);
    if (index < 0) throw new Error('Reference node is not a child of this parent');
    if (child === reference) return child;
    if (child.parentNode) {
      const oldParent = child.parentNode;
      const oldIndex = oldParent.children.indexOf(child);
      oldParent.removeChild(child);
      if (oldParent === this && oldIndex < index) index -= 1;
    }
    child.parentNode = this;
    this.children.splice(index, 0, child);
    return child;
  }

  replaceChildren(...children) {
    for (const child of this.children) child.parentNode = null;
    this.children.length = 0;
    children.forEach((child) => this.appendChild(child));
  }

  append(...children) { children.forEach((child) => this.appendChild(child)); }
  prepend(child) {
    if (!child) return null;
    if (child.parentNode) child.parentNode.removeChild(child);
    child.parentNode = this;
    this.children.unshift(child);
    return child;
  }

  removeChild(child) {
    const i = this.children.indexOf(child);
    if (i >= 0) this.children.splice(i, 1);
    if (child.parentNode === this) child.parentNode = null;
    return child;
  }

  remove() {
    if (this.parentNode) this.parentNode.removeChild(this);
  }

  setAttribute(name, value) {
    const text = String(value);
    this.attributes.set(name, text);
    if (name === 'id') this.id = text;
    if (name === 'class') this.className = text;
    if (name === 'style') parseStyle(this.style, text);
    if (name.startsWith('data-')) this.dataset[dataKey(name.slice(5))] = text;
  }

  getAttribute(name) { return this.attributes.get(name) ?? null; }
  removeAttribute(name) {
    this.attributes.delete(name);
    if (name.startsWith('data-')) {
      delete this.dataset[dataKey(name.slice(5))];
    }
  }

  addEventListener(type, fn) {
    if (!this._listeners.has(type)) this._listeners.set(type, []);
    this._listeners.get(type).push(fn);
  }

  removeEventListener(type, fn) {
    const list = this._listeners.get(type) || [];
    const i = list.indexOf(fn);
    if (i >= 0) list.splice(i, 1);
  }

  querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }

  querySelectorAll(selector) {
    const result = [];
    const token = String(selector).trim().split(/\s+/).at(-1);
    const visit = (node) => {
      for (const child of node.children || []) {
        if (child.nodeType === 1 && matchesSelector(child, token)) result.push(child);
        if (child.nodeType === 1) visit(child);
      }
    };
    visit(this);
    return result;
  }

  getBoundingClientRect() { return { x: 0, y: 0, top: 0, left: 0, right: 220, bottom: 180, width: 220, height: 180 }; }
  getTotalLength() { return 2 * Math.PI * 44; }
  focus() { this.ownerDocument.activeElement = this; }
  contains(node) { for (let p = node; p; p = p.parentNode) if (p === this) return true; return false; }
  closest(selector) {
    for (let node = this; node && node.nodeType === 1; node = node.parentNode) {
      if (matchesSelector(node, selector)) return node;
    }
    return null;
  }
  getContext() { return canvasContext(); }
}

class HudDocument {
  constructor() {
    this.head = new HudElement(this, 'head');
    this.body = new HudElement(this, 'body');
    this.documentElement = this.body;
    this.activeElement = this.body;
  }
  createElement(tagName) { return new HudElement(this, tagName); }
  createElementNS(_ns, tagName) { return this.createElement(tagName); }
  createTextNode(text) { return new HudText(String(text)); }
  getElementById(id) { return findElement([this.head, this.body], (node) => node.id === id); }
  querySelector(selector) { return this.head.querySelector(selector) || this.body.querySelector(selector); }
  querySelectorAll(selector) { return [...this.head.querySelectorAll(selector), ...this.body.querySelectorAll(selector)]; }
  addEventListener() {}
  removeEventListener() {}
}

function parseMarkup(parent, markup) {
  if (!markup) return;
  const stack = [parent];
  for (const token of markup.match(/<[^>]+>|[^<]+/g) || []) {
    if (token.startsWith('</')) { if (stack.length > 1) stack.pop(); continue; }
    if (!token.startsWith('<')) {
      if (token) stack.at(-1).appendChild(new HudText(token.replace(/&times;/g, '×')));
      continue;
    }
    if (token.startsWith('<!--') || token.startsWith('<!')) continue;
    const match = token.match(/^<\s*([\w:-]+)/);
    if (!match) continue;
    const element = parent.ownerDocument.createElement(match[1]);
    const attrs = token.slice(match[0].length, token.length - (token.endsWith('/>') ? 2 : 1));
    for (const attr of attrs.matchAll(/([\w:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g)) {
      element.setAttribute(attr[1], attr[2] ?? attr[3] ?? attr[4] ?? '');
    }
    stack.at(-1).appendChild(element);
    if (!token.endsWith('/>') && !['BR', 'HR', 'IMG', 'INPUT'].includes(element.tagName)) stack.push(element);
  }
}

function parseStyle(style, value) {
  for (const entry of String(value || '').split(';')) {
    const i = entry.indexOf(':');
    if (i > 0) style[entry.slice(0, i).trim()] = entry.slice(i + 1).trim();
  }
}

function dataKey(value) { return value.replace(/-([a-z])/g, (_m, c) => c.toUpperCase()); }

function matchesSelector(element, selector) {
  if (!selector) return false;
  if (selector.startsWith('.')) return element.classList.contains(selector.slice(1));
  if (selector.startsWith('#')) return element.id === selector.slice(1);
  if (selector.startsWith('[')) {
    const match = selector.match(/^\[([^=\]]+)(?:=([^\]]+))?\]$/);
    if (!match) return false;
    const expected = match[2]?.replace(/^['"]|['"]$/g, '');
    const actual = element.getAttribute(match[1]);
    return expected === undefined ? actual != null : actual === expected;
  }
  return element.tagName.toLowerCase() === selector.toLowerCase();
}

function findElement(roots, predicate) {
  const stack = [...roots];
  while (stack.length) {
    const node = stack.shift();
    if (predicate(node)) return node;
    stack.unshift(...(node.children || []).filter((child) => child.nodeType === 1));
  }
  return null;
}

function canvasContext() {
  const gradient = () => ({ addColorStop() {} });
  const target = {
    measureText: (text) => ({ width: String(text).length * 5 }),
    createLinearGradient: gradient,
    createRadialGradient: gradient,
    clearRect() {},
    fillRect() {},
    strokeRect() {},
    beginPath() {},
    arc() {},
    fill() {},
    stroke() {},
    moveTo() {},
    lineTo() {},
    closePath() {},
  };
  return new Proxy(target, {
    get(obj, key) { return key in obj ? obj[key] : () => {}; },
    set(obj, key, value) { obj[key] = value; return true; },
  });
}

class ListenerLedger {
  constructor() {
    this.rows = new Map(); // key -> { targetName, target, type, fn }
  }
  key(targetName, type, opts) {
    const capture = opts === true || (opts && typeof opts === 'object' && opts.capture === true);
    return `${targetName}|${type}|${capture ? 1 : 0}`;
  }
  add(targetName, target, type, fn, opts) {
    const key = this.key(targetName, type, opts);
    if (!this.rows.has(key)) this.rows.set(key, { targetName, target, type, fns: new Set() });
    this.rows.get(key).fns.add(fn);
  }
  remove(targetName, type, fn, opts) {
    const row = this.rows.get(this.key(targetName, type, opts));
    if (row) row.fns.delete(fn);
  }
  count(targetName, type) {
    let n = 0;
    for (const row of this.rows.values()) {
      if (targetName && row.targetName !== targetName) continue;
      if (type && row.type !== type) continue;
      n += row.fns.size;
    }
    return n;
  }
  dispatch(targetName, type, event = { type }) {
    for (const row of [...this.rows.values()]) {
      if (row.targetName !== targetName || row.type !== type) continue;
      for (const fn of [...row.fns]) fn(event);
    }
  }
  describe(targetName) {
    const parts = [];
    for (const row of this.rows.values()) {
      if (row.targetName !== targetName) continue;
      for (const fn of row.fns) parts.push(`${row.type}:${fn.name || 'anonymous'}`);
    }
    return parts.sort().join(', ');
  }
}

function installFixture() {
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const prevPerf = globalThis.performance;
  const prevGetComputedStyle = globalThis.getComputedStyle;
  const prevRaf = globalThis.requestAnimationFrame;

  const doc = new HudDocument();
  const ledger = new ListenerLedger();
  doc.addEventListener = (type, fn, opts) => ledger.add('document', doc, type, fn, opts);
  doc.removeEventListener = (type, fn, opts) => ledger.remove('document', type, fn, opts);

  const hudRoot = doc.createElement('div');
  hudRoot.id = 'hud';
  doc.body.appendChild(hudRoot);

  const aimReticle = doc.createElement('div');
  aimReticle.id = 'aim-reticle';
  aimReticle.appendChild(doc.createElement('svg'));
  doc.body.appendChild(aimReticle);

  const win = {
    innerWidth: 1920,
    innerHeight: 1080,
    devicePixelRatio: 1,
    addEventListener(type, fn, opts) { ledger.add('window', win, type, fn, opts); },
    removeEventListener(type, fn, opts) { ledger.remove('window', type, fn, opts); },
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
  };
  globalThis.window = win;
  globalThis.document = doc;
  let clockMs = 1000;
  globalThis.performance = { now: () => clockMs };
  const rafQueue = [];
  globalThis.requestAnimationFrame = (fn) => { rafQueue.push(fn); return rafQueue.length; };
  globalThis.getComputedStyle = (element) => ({
    display: element?.style?.display === 'none' ? 'none' : (element?.style?.display || 'block'),
    getPropertyValue: () => '',
  });

  const bus = createBus();
  const player = {
    id: 'player', type: 'ship', team: 1,
    pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, angle: 0, angVel: 0,
    turnRate: 3.0, hull: 100, hullMax: 100, shield: 60, shieldMax: 60, cap: 100, capMax: 100,
    boost: { energy: 100, max: 100, dashImpulse: 10, dashCdT: 0 },
    data: { defId: 'hitch', weapons: [], combat: { lockProgress: 0, lockTarget: null } },
  };
  const state = {
    mode: 'flight', playerId: 'player', simTime: 0, tick: 0,
    entities: new Map([[player.id, player]]), entityList: [player],
    player: {
      targetId: null, credits: 500,
      cargo: { items: {}, usedVolume: 0, capVolume: 40 },
      weaponRange: 900, heat: 0,
    },
    settings: {
      ui: { overviewOpen: false },
      video: { motionReduce: false, flashReduce: false },
      accessibility: { colorblindMode: 'none', reducedMotion: false, reducedFlash: false },
      gameplay: {}, controls: {}, audio: {}, graphics: {},
    },
    ui: { radarRange: 4000, trackedMissionId: null },
    input: { actions: { boost: false }, pointerScreen: { active: true, x: 960, y: 540 } },
    missions: { active: [] }, story: { beatIndex: -1 }, nav: {},
    world: { currentSectorId: 'helios', scanPings: {} },
    fuel: { current: 100, max: 100 },
  };
  const helpers = {
    worldToScreen: (pos, out) => {
      const o = out || {};
      o.x = 960 + (pos?.x || 0);
      o.y = 540 + (pos?.z || 0);
      o.onScreen = true;
      return o;
    },
  };
  const ctx = { bus, state, helpers };

  return {
    doc, win, ledger, bus, state, ctx, hudRoot, player,
    rootEl() {
      const el = doc.createElement('div');
      doc.body.appendChild(el);
      return el;
    },
    restore() {
      globalThis.document = prevDoc;
      globalThis.window = prevWin;
      globalThis.performance = prevPerf;
      globalThis.getComputedStyle = prevGetComputedStyle;
      if (prevRaf === undefined) delete globalThis.requestAnimationFrame;
      else globalThis.requestAnimationFrame = prevRaf;
    },
  };
}

test('ownListener returns an idempotent remover for exactly the handler it added', () => {
  const seen = [];
  const target = {
    addEventListener(type, fn) { seen.push(['add', type, fn]); },
    removeEventListener(type, fn) { seen.push(['remove', type, fn]); },
  };
  const handler = () => {};
  const off = ownListener(target, 'resize', handler);
  off();
  off();
  assert.deepEqual(seen.map(([kind, type]) => `${kind}:${type}`), ['add:resize', 'remove:resize']);
  assert.equal(seen[1][2], handler, 'the remover removes the same handler reference');
  assert.equal(typeof ownListener(null, 'resize', handler), 'function', 'a missing target still returns a remover');
});

test('five real HUD rebuilds leave the live window-listener count at its pre-build value', () => {
  const fx = installFixture();
  try {
    const beforeWindow = fx.ledger.count('window');
    const beforeDocument = fx.ledger.count('document');
    for (let i = 0; i < 5; i++) {
      const hud = createHud(fx.ctx);
      assert.ok(fx.ledger.count('window') > beforeWindow,
        `build ${i + 1} wires its window resize handlers (live: ${fx.ledger.describe('window')})`);
      fx.ledger.dispatch('window', 'resize', { type: 'resize' });
      hud.destroy();
      assert.equal(fx.ledger.count('window'), beforeWindow,
        `after destroy ${i + 1} no window listener survives (live: ${fx.ledger.describe('window')})`);
    }
    assert.equal(fx.ledger.count('document'), beforeDocument,
      `five HUD rebuilds leave no document listener behind (live: ${fx.ledger.describe('document')})`);
  } finally {
    fx.restore();
  }
});

test('five cargo bag create/destroy cycles leave the live window-listener count flat', () => {
  const fx = installFixture();
  try {
    const before = fx.ledger.count('window');
    for (let i = 0; i < 5; i++) {
      const bag = createCargoBag({ root: fx.rootEl(), state: fx.state, bus: fx.bus });
      assert.equal(fx.ledger.count('window'), before + 1,
        `bag ${i + 1} owns exactly one window resize listener while alive`);
      fx.ledger.dispatch('window', 'resize', { type: 'resize' });
      bag.destroy();
      assert.equal(fx.ledger.count('window'), before,
        `after bag destroy ${i + 1} its resize listener is gone (live: ${fx.ledger.describe('window')})`);
    }
  } finally {
    fx.restore();
  }
});

test('BaseScreen mount/onHide cycles (and the onShow reopen route) keep one owned resize listener', () => {
  const fx = installFixture();
  try {
    const screen = Object.assign(Object.create(baseScreen), { _rootEl: null, _ctx: null });
    const rootEl = fx.rootEl();
    const ctx = {
      state: { player: {}, ui: {}, world: { currentSectorId: 'helios' } },
      bus: fx.bus,
      registry: {
        get: (id) => (id === 'claims' ? { list: () => [], ledger: () => null } : null),
      },
    };
    const before = fx.ledger.count('window');
    for (let i = 0; i < 5; i++) {
      screen.mount(rootEl, ctx);
      assert.equal(fx.ledger.count('window'), before + 1,
        `mount ${i + 1} wires the field repaint exactly once`);
      fx.ledger.dispatch('window', 'resize', { type: 'resize' });
      screen.onHide();
      assert.equal(fx.ledger.count('window'), before,
        `onHide ${i + 1} removes the field repaint (live: ${fx.ledger.describe('window')})`);
      assert.equal(rootEl._orrBaseFieldResize, false, 'onHide clears the wired flag so a reopen can re-wire');
      // The ordinary reopen route: mount runs once, onShow runs on every open.
      screen.onShow(ctx);
      assert.equal(fx.ledger.count('window'), before + 1,
        `onShow ${i + 1} re-wires the field repaint for the reopened screen`);
      fx.ledger.dispatch('window', 'resize', { type: 'resize' });
      screen.onHide();
      assert.equal(fx.ledger.count('window'), before,
        `second onHide ${i + 1} removes it again (live: ${fx.ledger.describe('window')})`);
    }
  } finally {
    fx.restore();
  }
});
