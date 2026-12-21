// Lean presentation, step D1: the HUD input record. Under SF_RENDER_PATH=lean every HUD family
// paints only when its slice of the record changed or its own animation is live. These tests
// mutate one input and assert what paints; nothing changing must paint nothing.
import test, { mock } from 'node:test';
import { createAlerts } from '../src/ui/alerts.js';
import { weapons } from '../src/systems/weapons.js';
import assert from 'node:assert/strict';

import { registerRootHudTasks } from '../src/ui/hudRates.js';
import { createHud } from '../src/ui/hud.js';
import { createBus } from '../src/core/eventBus.js';
import { pumpUiFrame } from '../src/ui/uiFrameClock.js';
import {
  createHudLeanInputs, quantiseHudInput, hudActionMask, HUD_FAMILY, HUD_FAMILIES, HUD_SLOT,
  HUD_SLOT_COUNT, HUD_MISSING, HUD_QUANTA,
  captureHudLeanInputs, createHudLeanView,
} from '../src/ui/hudLeanInputs.js';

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
  // A real Text node's data IS its text: the cluster's rolling percent writes suffixes
  // (the AUTO word included) through data, so the fake must mirror it into textContent.
  get data() { return this._text; }
  set data(value) { this._text = String(value); }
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

// ---- the fixture: the real HUD on the shim, driven the way uiRoot drives it -------------------
function mountLeanFixture({ motionReduce = false } = {}) {
  const prev = {
    document: globalThis.document, window: globalThis.window, performance: globalThis.performance,
    getComputedStyle: globalThis.getComputedStyle, requestAnimationFrame: globalThis.requestAnimationFrame,
  };
  const doc = new HudDocument();
  const hudRoot = doc.createElement('div');
  hudRoot.id = 'hud';
  doc.body.appendChild(hudRoot);
  const alertsRoot = doc.createElement('div');
  alertsRoot.id = 'alerts';
  doc.body.appendChild(alertsRoot);

  // A live class collection, as the browser hands one out: reads walk the tree, the call happens once.
  const walk = HudDocument.prototype.querySelectorAll;
  doc.getElementsByClassName = (cls) => new Proxy([], {
    get(_target, key) {
      const items = walk.call(doc, `.${cls}`);
      if (key === 'length') return items.length;
      if (typeof key === 'string' && /^\d+$/.test(key)) return items[Number(key)];
      const value = items[key];
      return typeof value === 'function' ? value.bind(items) : value;
    },
  });

  let nowMs = 1000;
  globalThis.document = doc;
  globalThis.window = {
    innerWidth: 1920, innerHeight: 1080, devicePixelRatio: 1,
    addEventListener() {}, removeEventListener() {},
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
  };
  globalThis.performance = { now: () => nowMs };
  const rafQueue = [];
  globalThis.requestAnimationFrame = (fn) => { rafQueue.push(fn); return rafQueue.length; };
  globalThis.getComputedStyle = (element) => ({
    display: element?.style?.display === 'none' ? 'none' : (element?.style?.display || 'block'),
    getPropertyValue: () => '',
  });

  const bus = createBus();
  const player = {
    id: 'player', type: 'ship', team: 1, alive: true,
    pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, angle: 0, angVel: 0, turnRate: 3.0,
    hull: 100, hullMax: 100, shield: 60, shieldMax: 60, cap: 100, capMax: 100,
    boost: { energy: 100, max: 100, dashImpulse: 10, dashCdT: 0 },
    data: { defId: 'hitch', weapons: [], combat: { lockProgress: 0, lockTarget: null } },
  };
  const state = {
    mode: 'flight', playerId: 'player', simTime: 0, tick: 0,
    entities: new Map([[player.id, player]]), entityList: [player],
    player: { targetId: null, credits: 500, cargo: { items: {}, usedVolume: 0, capVolume: 40 }, weaponRange: 900, heat: 0 },
    settings: {
      ui: { overviewOpen: false },
      video: { motionReduce, flashReduce: false },
      accessibility: { colorblindMode: 'none', reducedMotion: motionReduce, reducedFlash: false },
      gameplay: {}, controls: {}, audio: {}, graphics: {},
    },
    ui: { radarRange: 4000, trackedMissionId: null },
    input: { actions: { boost: false }, pointerScreen: { active: true, x: 960, y: 540 } },
    missions: { active: [] }, story: { beatIndex: -1 }, nav: {},
    world: { currentSectorId: 'helios', scanPings: {} }, fuel: { current: 100, max: 100 },
  };
  const helpers = {
    worldToScreen: (pos, out) => {
      const o = out || {};
      o.x = 960 + (pos?.x || 0); o.y = 540 + (pos?.z || 0); o.onScreen = true;
      return o;
    },
  };
  const hud = createHud({ bus, state, helpers });
  return {
    doc, hudRoot, player, state, bus, hud, helpers,
    record: hud.getPresentationLean(),
    // The production path: uiRoot calls frame(dt, true), so the HUD's own scheduler carries the
    // readouts, mission tracker, context row and target card on a real (advancing) clock.
    step(dt = 1 / 60) {
      nowMs += dt * 1000;
      state.simTime += dt;
      state.tick += 1;
      hud.frame(dt, true);
    },
    pausedStep(dt, entering) {
      nowMs += dt * 1000;
      hud.frame(0, true, false, entering);
    },
    steps(n, dt = 1 / 60) { for (let i = 0; i < n; i++) this.step(dt); },
    flushRaf() { for (const fn of rafQueue.splice(0)) fn(); pumpUiFrame(); },
    restore() {
      hud.destroy();
      for (const [key, value] of Object.entries(prev)) {
        if (value === undefined) delete globalThis[key]; else globalThis[key] = value;
      }
    },
  };
}

// ---- DOM write counter (mirrors test/hud-g-lag.test.mjs) ---------------------------------------
function describe(el) {
  const cls = String(el._className || el.className || '').split(/\s+/).filter(Boolean).slice(0, 3).join('.');
  return `${String(el.tagName || '?').toLowerCase()}${el.id ? `#${el.id}` : ''}${cls ? `.${cls}` : ''}`;
}

function countDomWrites(doc, action) {
  const writes = [];
  const seen = new WeakSet();
  const wrapped = new WeakSet();
  const watch = (el) => {
    if (!el || seen.has(el)) return;
    seen.add(el);
    for (const name of el.nodeType === 3 ? ['textContent', 'data'] : ['textContent', 'innerHTML']) {
      const descriptor = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), name);
      Object.defineProperty(el, name, {
        configurable: true,
        get: descriptor.get,
        set(value) {
          writes.push(`${name} on ${describe(el.parentNode || el)}`);
          descriptor.set.call(el, value);
        },
      });
    }
    if (el.nodeType !== 1) return;
    const style = el.style;
    if (style && !wrapped.has(el)) {
      wrapped.add(el);
      const proxied = new Proxy(style, {
        set(target, prop, value) {
          // `setProperty` routes here too; the HUD's own caches already filter unchanged values,
          // so anything that lands here is a real write the browser must service.
          writes.push(`style.${String(prop)}=${JSON.stringify(String(value)).slice(0, 30)} on ${describe(el)}`);
          target[prop] = value;
          return true;
        },
      });
      Object.defineProperty(el, 'style', { configurable: true, get: () => proxied, set: (v) => { proxied.cssText = v; } });
    }
    if (el.setAttribute) {
      const original = el.setAttribute.bind(el);
      el.setAttribute = (name, value) => { writes.push(`attr:${name} on ${describe(el)}`); return original(name, value); };
    }
    if (el.removeAttribute) {
      const original = el.removeAttribute.bind(el);
      el.removeAttribute = (name) => { writes.push(`rmattr:${name} on ${describe(el)}`); return original(name); };
    }
    if (el.classList) {
      for (const method of ['add', 'remove', 'toggle']) {
        const original = el.classList[method].bind(el.classList);
        el.classList[method] = (...args) => { writes.push(`class:${method} on ${describe(el)}`); return original(...args); };
      }
    }
    for (const child of el.children || []) watch(child);
  };
  watch(doc.body);
  action();
  return writes;
}

const attrWrites = (writes, name, where) => writes.filter((line) => line === `attr:${name} on ${where}`);
const realWrites = (writes) => writes.filter((line) => !line.startsWith('attr:data-placement-frame on div.sf-threat-halo'));

// ---- the record itself (pure) -----------------------------------------------------------------

test('the HUD builds its input record on mount', () => {
  const fx = mountLeanFixture();
  try {
    assert.ok(fx.record, 'the HUD always owns an input record');
    fx.steps(30);
  } finally {
    fx.restore();
  }
});

test('every slot belongs to exactly one family, laid out contiguously', () => {
  let next = 0;
  for (const family of HUD_FAMILIES) {
    assert.equal(family.start, next, `${family.name} starts where the previous family ended`);
    assert.ok(family.count > 0, `${family.name} owns at least one input`);
    next += family.count;
  }
  assert.equal(next, HUD_SLOT_COUNT);
  assert.equal(new Set(Object.values(HUD_SLOT)).size, HUD_SLOT_COUNT, 'no two names share a slot');
});

test('inputs quantise to what a pixel can show; a missing input settles like any other value', () => {
  assert.equal(quantiseHudInput(1.1, HUD_QUANTA.gLagPx), 4);
  assert.equal(quantiseHudInput(1.2, HUD_QUANTA.gLagPx), 5);
  assert.equal(quantiseHudInput(0.995, HUD_QUANTA.fraction), 199);
  assert.equal(quantiseHudInput(0.9951, HUD_QUANTA.fraction), quantiseHudInput(0.9949, HUD_QUANTA.fraction));
  assert.equal(quantiseHudInput(NaN, 1), HUD_MISSING);
  assert.equal(HUD_MISSING === HUD_MISSING, true, 'unlike NaN, the missing marker compares equal to itself');
});

test('a family is due when its slice moved, its animation is live, it was invalidated or its quiet age ran out', () => {
  const r = createHudLeanInputs();
  const F = HUD_FAMILY.READOUTS;
  assert.equal(r.due(F), true, 'every family starts dirty');
  r.ran(F);
  assert.equal(r.due(F), false, 'nothing moved');
  r.put(HUD_SLOT.hull, 199);
  assert.equal(r.due(F), true, 'one quantum of hull moved the slice');
  r.ran(F);
  r.put(HUD_SLOT.hull, 199);
  assert.equal(r.due(F), false, 'the same value again is not a change');
  assert.equal(r.due(F, true), true, 'a live animation always runs');
  r.tick(0.49);
  assert.equal(r.due(F), false);
  r.tick(0.02);
  assert.equal(r.due(F), true, 'the text family keeps its bounded safety refresh');
  r.ran(F);
  r.invalidateAll();
  assert.equal(r.due(F), true, 'resize/settings/restore force a repaint');
  r.ran(F);
  // Geometry families never refresh by age: a settled crosshair stays silent forever.
  const G = HUD_FAMILY.RETICLE;
  r.ran(G);
  r.tick(1000);
  assert.equal(r.due(G), false);
  assert.ok(r.stats(G).skips >= 1, 'skips are counted');
});

test('ids intern to stable small integers without retaining objects', () => {
  const r = createHudLeanInputs();
  assert.equal(r.intern(null), 0);
  assert.equal(r.intern(undefined), 0);
  const a = r.intern('ship-7');
  assert.equal(r.intern('ship-7'), a);
  assert.notEqual(r.intern('ship-8'), a);
  const obj = {};
  assert.equal(r.intern(obj), r.intern(obj));
  assert.notEqual(r.intern({}), r.intern(obj));
});

test('the action mask tells pressed from held and sees every power verb', () => {
  assert.equal(hudActionMask(null), 0);
  const pressed = hudActionMask({ pull: { pressed: true } });
  const held = hudActionMask({ pull: { held: true } });
  assert.ok(pressed > 0 && held > 0 && pressed !== held);
  assert.notEqual(hudActionMask({ massline: { latch: true } }), hudActionMask({ massline: { held: true } }));
  assert.notEqual(hudActionMask({ cloakToggle: true }), hudActionMask({ gyreSnare: true }));
  assert.equal(hudActionMask({ boost: false }), 0);
});

// ---- the HUD on the lean path ------------------------------------------------------------------

test('lean: nothing changes -> zero DOM writes, and the families skip', () => {
  const fx = mountLeanFixture();
  try {
    assert.ok(fx.record, 'the lean HUD owns an input record');
    // Quiet dimming intentionally changes the glass just after 2.5 seconds.
    fx.steps(180);
    assert.equal(fx.hudRoot.getAttribute('data-sf-quiet'), '1');
    const before = HUD_FAMILIES.map((_, i) => fx.record.stats(i));
    const writes = countDomWrites(fx.doc, () => fx.steps(30));
    assert.deepEqual(realWrites(writes), [], `a settled lean frame must not repaint: ${realWrites(writes).slice(0, 8).join(', ')}`);
    const after = HUD_FAMILIES.map((_, i) => fx.record.stats(i));
    for (const name of ['GLOC', 'READOUTS', 'MISSION_TRACKER', 'CONTEXT_ROW']) {
      const i = HUD_FAMILY[name];
      assert.ok(after[i].skips > before[i].skips, `${name} must skip while its inputs hold still`);
    }
    // Three settled seconds: the 5 Hz slow families paint at most at their 2 Hz safety refresh.
    const runsBefore = fx.record.stats(HUD_FAMILY.MISSION_TRACKER).runs;
    fx.steps(180);
    const ran = fx.record.stats(HUD_FAMILY.MISSION_TRACKER).runs - runsBefore;
    assert.ok(ran <= 7, `the mission tracker ran ${ran} times in 3 settled seconds; its job fired ~15`);
  } finally {
    fx.restore();
  }
});

test('lean: one quantum of hull paints the readout once', () => {
  const fx = mountLeanFixture();
  try {
    fx.steps(150);
    const shownBefore = fx.hudRoot.getAttribute('data-hud-attention');
    assert.notEqual(shownBefore, 'fight', 'a calm flight starts outside the fight state');
    fx.player.hull = 99.5; // one 1/200 quantum of a 100-point hull
    const writes = countDomWrites(fx.doc, () => fx.steps(24));
    assert.equal(attrWrites(writes, 'data-hud-attention', 'div#hud').length, 1,
      `the hit must repaint the attention readout exactly once: ${writes.join(', ')}`);
    assert.equal(fx.hudRoot.getAttribute('data-hud-attention'), 'fight');
    // The hull plate's damage trail plays out (that animation is the cluster's own, per frame);
    // then nothing further changes and the next frames write nothing at all.
    fx.steps(300);
    const quiet = countDomWrites(fx.doc, () => fx.steps(24));
    assert.deepEqual(realWrites(quiet), []);
  } finally {
    fx.restore();
  }
});

test('lean: a sub-quantum move is not a change; a full quantum is', () => {
  const fx = mountLeanFixture();
  try {
    fx.steps(150);
    const T = HUD_FAMILY.MISSION_TRACKER;
    fx.player.pos.x = 0.3; // under the tracker's 1 wu range quantum
    fx.steps(1);
    assert.equal(fx.record.changed(T), false, 'a 0.3 wu drift is not a new range');
    const writes = countDomWrites(fx.doc, () => fx.steps(6));
    assert.deepEqual(realWrites(writes), []);
    const runs = fx.record.stats(T).runs;
    fx.player.pos.x = 1.6; // past the next quantum
    fx.steps(16);
    assert.ok(fx.record.stats(T).runs > runs, 'a full quantum repaints the tracker on its next tick');
    assert.equal(fx.record.changed(T), false, 'and it painted from the new position');
  } finally {
    fx.restore();
  }
});

test('lean: a shield polled at zero does not glitch the HUD; only the combat:damage brokeShield event does (same rule as hud-g-lag.test.mjs)', () => {
  const fx = mountLeanFixture();
  try {
    fx.player.shield = 50;
    fx.steps(2);
    assert.equal(fx.hud.getDisrupted(), false);
    // A drop that never crosses a quantum boundary would hide nothing here: the edge reads raw values.
    fx.player.shield = 0.2;
    fx.steps(1);
    fx.player.shield = 0;
    fx.steps(1);
    fx.flushRaf();
    assert.equal(fx.hud.getDisrupted(), false, 'a polled shield drop must not trigger the glitch (one shield break, one disruption)');
    fx.bus.emit('combat:damage', { targetId: fx.player.id, brokeShield: true });
    fx.flushRaf();
    assert.equal(fx.hud.getDisrupted(), true, 'the sim brokeShield event glitches the HUD on the lean path');
  } finally {
    fx.restore();
  }
});

test('lean: the G-LOC vignette fades, then sleeps (display none after 220 ms) and stays asleep', () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  const fx = mountLeanFixture();
  try {
    const vignette = fx.hudRoot.querySelector('.sf-gloc-vignette');
    assert.ok(vignette, 'gloc vignette mounted');
    fx.player.angVel = 2.8;
    fx.steps(70);
    assert.ok(fx.hud.getGLocVignetteOpacity() > 0.1, 'a sustained max-rate turn builds tunnel vision');
    assert.equal(vignette.style.display, 'block');
    fx.player.angVel = 0;
    fx.steps(45);
    assert.equal(fx.hud.getGLocVignetteOpacity(), 0, 'vision clears');
    assert.equal(vignette.style.display, 'block', 'the fade plays out before the layer sleeps');
    mock.timers.tick(220);
    assert.equal(vignette.style.display, 'none', 'the faded layer leaves the compositor');
    const writes = countDomWrites(fx.doc, () => { fx.steps(30); mock.timers.tick(1000); });
    assert.deepEqual(writes.filter((line) => line.includes('sf-gloc-vignette')), [], 'a sleeping vignette is never touched');
    assert.equal(vignette.style.display, 'none');
  } finally {
    fx.restore();
    mock.timers.reset();
  }
});

test('lean: optical g-lag still steps with no DOM reticle to paint (fh2-feel-frame-16)', () => {
  const fx = mountLeanFixture();
  try {
    assert.equal(fx.doc.getElementById('aim-reticle'), null, 'no aim-reticle element exists');
    fx.steps(5);
    fx.player.angVel = 3.5;
    fx.steps(15);
    const x = fx.hud.getGLagOffset().x;
    assert.ok(x < -1.25, `the lag leans away from the turn, got ${x}`);
    fx.player.angVel = 0;
    fx.steps(90);
    assert.deepEqual(fx.hud.getGLagOffset(), { x: 0, y: 0 }, 'a settled spring returns to exactly zero');
  } finally {
    fx.restore();
  }
});

test('lean: autofire puts the one word AUTO on the weapon heat row and takes it away', () => {
  const fx = mountLeanFixture();
  try {
    const heatTexts = () => fx.hudRoot.querySelectorAll('.orr-value').map((n) => n.textContent).join('|');
    fx.steps(10);
    assert.ok(!heatTexts().includes('AUTO'), `no AUTO word while autofire is off: ${heatTexts()}`);
    fx.state.input.autoFire = true;
    fx.steps(10);
    assert.ok(heatTexts().includes('AUTO'), `the heat row says AUTO under autofire: ${heatTexts()}`);
    fx.state.input.autoFire = false;
    fx.steps(10);
    assert.ok(!heatTexts().includes('AUTO'), `the AUTO word leaves with autofire: ${heatTexts()}`);
  } finally {
    fx.restore();
  }
});

test('lean: reduced motion keeps the crosshair still and the vignette dark', () => {
  const fx = mountLeanFixture({ motionReduce: true });
  try {
    fx.player.angVel = 5;
    fx.player.vel.z = 200;
    fx.steps(40);
    assert.deepEqual(fx.hud.getGLagOffset(), { x: 0, y: 0 });
    assert.equal(fx.hud.getGLocVignetteOpacity(), 0);
  } finally {
    fx.restore();
  }
});

test('lean: steady flight runs no document query, and the Swarm round panel comes from the HUD strip', () => {
  const fx = mountLeanFixture();
  try {
    const leftContext = fx.hudRoot.querySelector('.sf-leftcontext');
    assert.ok(leftContext, 'the HUD mounts its own left context strip');
    fx.steps(60);
    // The Swarm round panel arrives the way survivalHud mounts it: a child of the strip.
    const crun = fx.doc.createElement('div');
    crun.className = 'sf-crun';
    leftContext.appendChild(crun);
    fx.state.run = { kind: 'survival', phase: 'combat' };
    fx.steps(30);
    const calls = [];
    const trap = (target, name) => {
      const original = target[name];
      target[name] = (...args) => { calls.push(`${name}(${args[0]})`); return original.apply(target, args); };
      return () => { target[name] = original; };
    };
    const untrap = [trap(fx.doc, 'querySelector'), trap(fx.doc, 'querySelectorAll')];
    fx.doc.getElementsByClassName = (cls) => { calls.push(`getElementsByClassName(${cls})`); return []; };
    try {
      fx.steps(60);
    } finally {
      untrap.forEach((fn) => fn());
      delete fx.doc.getElementsByClassName;
    }
    assert.deepEqual(calls, [], `steady lean flight must not query the document: ${calls.slice(0, 6).join(', ')}`);
  } finally {
    fx.restore();
  }
});

test('lean: the power rail reads its ordnance while a socket is live and rests while it is settled', () => {
  const fx = mountLeanFixture();
  try {
    fx.steps(150);
    const rail = HUD_FAMILY.POWER_RAIL;
    const settledRuns = fx.record.stats(rail).runs;
    fx.steps(60);
    const settled = fx.record.stats(rail).runs - settledRuns;
    assert.ok(settled <= 3, `a settled rail keeps only its 2 Hz safety read, ran ${settled} in one second`);
    // A press changes the action mask: the rail reads on its next job tick.
    fx.state.input.actions.pull = { pressed: true };
    const pressRuns = fx.record.stats(rail).runs;
    fx.steps(15);
    assert.ok(fx.record.stats(rail).runs > pressRuns, 'a press reaches the rail on its next read');
  } finally {
    fx.restore();
  }
});

test('lean: a fade whose last positive frame rounds to zero still arms the sleep', () => {
  // The last positive frame of a decay can land under half a 0.001 quantum: it rounds to the same
  // 0 as a clear screen. The zero branch (the one that arms the 220 ms hide) must still run on the
  // next frame, or the full-screen layer stays in the compositor until the next G-LOC.
  mock.timers.enable({ apis: ['setTimeout'] });
  const fx = mountLeanFixture();
  try {
    const vignette = fx.hudRoot.querySelector('.sf-gloc-vignette');
    fx.player.angVel = 2.8;
    let built = 0;
    for (let i = 0; i < 42; i++) { fx.step(1 / 60); built += 1 / 60; } // the HUD's own sum
    assert.equal(vignette.style.display, 'block');
    fx.player.angVel = 0;
    // One decay step that leaves 0.6003 s of build-up: a fraction of 0.00025, painted as 0.000.
    fx.step((built - 0.6003) / 2.8);
    assert.equal(vignette.style.display, 'block');
    fx.steps(120);
    mock.timers.tick(1000);
    assert.equal(vignette.style.display, 'none', 'the faded layer must sleep even after a sub-quantum last frame');
  } finally {
    fx.restore();
    mock.timers.reset();
  }
});

test('the target card slice follows the card subject, the gun target and the divergence row', () => {
  const r = createHudLeanInputs();
  const view = createHudLeanView();
  const state = { player: { cargo: {} }, nav: {} };
  const player = { pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, hull: 100, hullMax: 100 };
  const T = HUD_FAMILY.TARGET_CARD;
  captureHudLeanInputs(r, state, player, null, view);
  r.ran(T);
  view.targetId = 'h1';
  view.targetGunId = 'h1';
  view.targetDivergent = true;
  captureHudLeanInputs(r, state, player, { pos: { x: 50, z: 0 }, hull: 50, hullMax: 100 }, view);
  assert.equal(r.changed(T), true, 'the guns taking a hull with nothing selected repaints the card');
  r.ran(T);
  view.targetGunId = 'h2';
  captureHudLeanInputs(r, state, player, { pos: { x: 50, z: 0 }, hull: 50, hullMax: 100 }, view);
  assert.equal(r.changed(T), true, 'a new gun target changes the GUNS ON row');
  r.ran(T);
  view.targetDivergent = false;
  captureHudLeanInputs(r, state, player, { pos: { x: 50, z: 0 }, hull: 50, hullMax: 100 }, view);
  assert.equal(r.changed(T), true, 'the guns rejoining the selection drops the row');
});

function addThreat(fx, id, name) {
  const ship = { id, type: 'ship', team: 3, alive: true,
    pos: { x: 120, z: 0 }, vel: { x: 0, z: 0 }, hull: 80, hullMax: 100, shield: 0, shieldMax: 0,
    data: { name, ai: { hostileTeams: [1] }, combat: { lockTarget: fx.player.id, lockProgress: 1 } } };
  fx.state.entities.set(id, ship);
  fx.state.entityList.push(ship);
  return ship;
}

test('a lost selection keeps its name and retarget hint briefly, yields to a new ship, then clears', () => {
  const fx = mountLeanFixture();
  try {
    const a = addThreat(fx, 'a', 'Hammer');
    const b = addThreat(fx, 'b', 'Tongs');
    fx.state.player.targetId = a.id;
    fx.steps(5);
    const panel = fx.doc.querySelector('.sf-target');
    const name = panel.querySelector('.sf-target__name');
    assert.match(name.textContent, /Hammer/);
    a.alive = false;
    fx.steps(4);
    assert.match(name.textContent, /Hammer.*Lost.*Tab/i);
    assert.equal(panel.getAttribute('aria-disabled'), 'true');
    fx.state.player.targetId = b.id;
    fx.steps(4);
    assert.match(name.textContent, /Tongs/);
    assert.equal(panel.classList.contains('sf-target--lost'), false);
    b.alive = false;
    fx.state.player.targetId = null;
    fx.steps(4);
    assert.match(name.textContent, /Tongs.*Lost/);
    fx.steps(20, .1);
    assert.equal(panel.style.display, 'none');
  } finally { fx.restore(); }
});

test('the missile lamp follows the active attacker without firing a second drive interlock', () => {
  const fx = mountLeanFixture();
  try {
    const { bus, state } = fx;
    const alerts = createAlerts({ bus, state });
    const system = Object.assign(Object.create(weapons), { bus, _playerIncomingLock: false });
    const edges = [];
    bus.on('combat:lockChanged', p => edges.push(p.locked));
    const first = addThreat(fx, 'a', 'Hammer');
    const second = addThreat(fx, 'b', null);
    const read = () => {
      system._publishIncomingLock(state);
      alerts.tick(1 / 60);
      return [...fx.doc.querySelectorAll('.sf-alert__text')].map(el => el.textContent).join(' ');
    };
    assert.match(read(), /Missile lock.*Hammer/);
    first.alive = false;
    assert.match(read(), /Missile lock.*Unknown attacker/);
    assert.deepEqual(edges, [true]);
    second.alive = false;
    assert.doesNotMatch(read(), /Missile lock/);
    assert.deepEqual(edges, [true, false]);
  } finally { fx.restore(); }
});

test('lean: the card subject is the hull on the Massline when nothing is selected', () => {
  // The Massline takes fire control: the guns address the hull on the line, and with nothing
  // selected the card describes that hull (engagedContactReadout). Its slice must watch it.
  const fx = mountLeanFixture();
  try {
    const hostile = {
      id: 'h1', type: 'ship', team: 3, alive: true, pos: { x: 120, z: 0 }, vel: { x: 0, z: 0 },
      hull: 80, hullMax: 100, shield: 0, shieldMax: 0, data: { ai: { hostileTeams: [1] } },
    };
    fx.state.entities.set(hostile.id, hostile);
    fx.state.entityList.push(hostile);
    fx.state.player.tether = { active: true, targetId: 'h1' };
    fx.steps(3);
    const S = HUD_SLOT;
    assert.equal(fx.record.values[S.targetDivergent], 1, 'the guns diverge from the (empty) selection');
    assert.equal(fx.record.values[S.targetGunId], fx.record.intern('h1'));
    assert.equal(fx.record.values[S.targetId], fx.record.intern('h1'), 'the engaged hull is the subject');
    assert.equal(fx.record.values[S.targetHull], quantiseHudInput(0.8, HUD_QUANTA.fraction), 'its hull is watched');
    fx.steps(12);
    assert.ok(fx.doc.body.textContent.includes('GUNS ON THIS SHIP'), 'the card describes the engaged hull and says the guns are on it');
    fx.steps(30);
    hostile.hull = 60;
    fx.steps(12);
    assert.equal(fx.record.painted[S.targetHull], quantiseHudInput(0.6, HUD_QUANTA.fraction),
      'damage to the engaged hull repaints the card on its own clock');
  } finally {
    fx.restore();
  }
});

test('lean: a waypoint that moves, and the stern-view camera turning, move the tracker needle', () => {
  const fx = mountLeanFixture();
  try {
    const needle = fx.hudRoot.querySelector('.sf-mt-dial__needle');
    assert.ok(needle, 'the tracker dial mounts its needle');
    const T = HUD_FAMILY.MISSION_TRACKER;
    // Step until the tracker has just painted: its 0.5 s safety refresh is then far away, so a
    // needle that moves within the next 0.2 s moved because its input changed.
    const afterFreshPaint = () => {
      const runs = fx.record.stats(T).runs;
      for (let i = 0; i < 60 && fx.record.stats(T).runs === runs; i++) fx.step();
    };
    const wp = { pos: { x: 400, z: 0 }, label: 'Beacon' };
    fx.state.nav.waypoint = wp;
    fx.steps(60);
    afterFreshPaint();
    const pointed = needle.style.transform;
    assert.match(pointed, /^rotate\(/, 'the needle points at the waypoint');
    // Same waypoint object, new place (a waypoint riding a moving body); the ship holds still.
    wp.pos.z = 400;
    fx.steps(12);
    assert.notEqual(needle.style.transform, pointed, 'a moved waypoint turns the needle on its next tick');
    // Stern view: the needle is measured against the camera's yaw. Turn the camera in place.
    fx.state.settings.gameplay.steeringView = 'racing';
    const m = new Array(16).fill(0);
    m[8] = -1; m[10] = 0; // yaw 0
    fx.state.camera = { obj: { matrixWorld: { elements: m } } };
    fx.steps(60);
    afterFreshPaint();
    const sternBefore = needle.style.transform;
    assert.notEqual(fx.record.values[HUD_SLOT.trackerYaw], HUD_MISSING, 'the stern view records the camera yaw');
    m[8] = -Math.cos(0.3); m[10] = -Math.sin(0.3); // the camera turned ~17 degrees, the ship did not move
    fx.steps(12);
    assert.notEqual(needle.style.transform, sternBefore, 'turning in place turns the needle');
  } finally {
    fx.restore();
  }
});

test('lean: cargo and bomb events reach the power rail; a tow reaches the hold line', () => {
  const fx = mountLeanFixture();
  try {
    fx.steps(60);
    const v = fx.record.values[HUD_SLOT.powerVersion];
    fx.bus.emit('cargo:changed', {});
    fx.bus.emit('bombs:stockChanged', {});
    assert.ok(fx.record.values[HUD_SLOT.powerVersion] >= (v === HUD_MISSING ? 0 : v) + 2,
      'bomb stock that comes from the hold re-reads the rail');
    const C = HUD_FAMILY.CARGO_BAR;
    fx.steps(30);
    fx.state.player.tether = { active: true, targetId: 'pod-1' };
    fx.steps(1);
    assert.equal(fx.record.changed(C), true, 'latching loose cargo changes the hold line');
  } finally {
    fx.restore();
  }
});

test('lean: a card mounted through the Stage flow column wakes the context row on its next tick', () => {
  const fx = mountLeanFixture();
  try {
    // The live lanes as the Stage builds them: #toasts > .sf-stage__flow > .sf-toast, and the
    // same column inside #alerts. The lane's own child count never moves when a card comes or goes.
    const toastsLane = fx.doc.createElement('div');
    toastsLane.id = 'toasts';
    fx.doc.body.appendChild(toastsLane);
    const toastFlow = fx.doc.createElement('div');
    toastFlow.className = 'sf-stage__flow';
    toastsLane.appendChild(toastFlow);
    const alertsLane = fx.doc.getElementById('alerts');
    const alertFlow = fx.doc.createElement('div');
    alertFlow.className = 'sf-stage__flow';
    alertsLane.appendChild(alertFlow);

    const R = HUD_FAMILY.CONTEXT_ROW;
    fx.steps(150);
    // Step until a context-row pass has just run, so the 0.5 s safety floor is far away; a run
    // inside the next 5 Hz tick can then only be the change itself.
    const waitForRun = (limit) => {
      const start = fx.record.stats(R).runs;
      for (let i = 0; i < limit; i++) {
        fx.step();
        if (fx.record.stats(R).runs > start) return i + 1;
      }
      return Infinity;
    };
    assert.ok(Number.isFinite(waitForRun(60)), 'the settled context row still runs on its safety floor');

    const toastChildren = toastsLane.children.length;
    const receipt = fx.doc.createElement('div');
    receipt.className = 'sf-toast';
    toastFlow.appendChild(receipt);
    assert.equal(toastsLane.children.length, toastChildren, 'the lane child count did not move');
    const afterReceipt = waitForRun(13);
    assert.ok(afterReceipt <= 13, `a receipt in the flow column ran the context row after ${afterReceipt} frames`);

    waitForRun(60);
    receipt.classList.add('sf-toast--out');
    assert.ok(waitForRun(13) <= 13, 'a receipt fading out is a change on the next tick');

    waitForRun(60);
    const alert = fx.doc.createElement('div');
    alert.className = 'sf-alert';
    alertFlow.appendChild(alert);
    assert.ok(waitForRun(13) <= 13, 'an alert in the flow column ran the context row on the next tick');

    waitForRun(60);
    alertFlow.removeChild(alert);
    assert.ok(waitForRun(13) <= 13, 'an alert clearing ran the context row on the next tick');
  } finally {
    fx.restore();
  }
});

test('quiet coasting writes no text across slow passes and speed changes on the displayed frame', () => {
  const fx = mountLeanFixture();
  try {
    fx.player.vel.x = 50;
    fx.steps(180);
    assert.equal(fx.hudRoot.getAttribute('data-speed'), '50');
    const writes = countDomWrites(fx.doc, () => {
      for (let i = 0; i < 90; i++) {
        fx.player.pos.x += fx.player.vel.x / 60;
        fx.step();
      }
    });
    assert.deepEqual(writes.filter(line => /^(textContent|data|innerHTML) on /.test(line)), []);
    fx.player.vel.x = 61;
    fx.step();
    assert.equal(fx.hudRoot.getAttribute('data-speed'), '61');
  } finally {
    fx.restore();
  }
});

test('paused screens and watch pins refresh while the simulation clock stands still', () => {
  const fx = mountLeanFixture();
  try {
    let screens = 0;
    let watches = 0;
    let open = false;
    const ctx = { state: fx.state };
    const def = { refresh(context, options) {
      assert.equal(context, ctx);
      assert.deepEqual(options, { periodic: true });
      screens++;
    } };
    registerRootHudTasks({ hud: fx.hud, ctx,
      screenManager: { isOpen: () => open, getActiveScreenDef: () => def },
      watchlistHud: { refresh() { watches++; } },
    });
    fx.step();
    const start = fx.state.simTime;
    open = true;
    const before = watches;
    for (let i = 0; i < 12; i++) fx.pausedStep(.1, i === 0);
    assert.equal(fx.state.simTime, start);
    assert.equal(screens, 3);
    assert.equal(watches, before + 1);
    open = false;
    fx.hud.forceRefresh();
    fx.step(5);
    assert.equal(screens, 3);
    assert.equal(watches, before + 1, 'resume rebases elapsed deadlines');
    fx.steps(61);
    assert.equal(watches, before + 2);
  } finally {
    fx.restore();
  }
});

test('an attack telegraph reaches the displayed halo between overlay and contact passes', () => {
  const fx = mountLeanFixture();
  try {
    const attacker = {
      id: 'winder', type: 'ship', team: 3, alive: true, hull: 50, hullMax: 50,
      pos: { x: 1400, z: 0 }, vel: { x: 0, z: 0 }, data: { encounter: true },
    };
    fx.state.entities.set(attacker.id, attacker);
    fx.state.entityList.push(attacker);
    const project = fx.helpers.worldToScreen;
    fx.helpers.worldToScreen = (pos, out) => {
      const screen = project(pos, out);
      screen.onScreen = screen.x >= 0 && screen.x < 1920 && screen.y >= 0 && screen.y < 1080;
      return screen;
    };
    fx.steps(3, 1 / 120);
    const marks = fx.hud.getWorldMarkerState().source.threatHalo.hostiles;
    const warning = () => marks.find(mark => mark.show && mark.id === attacker.id);
    assert.equal(warning().telegraph, false);
    fx.bus.emit('ai:telegraph', { entityId: attacker.id, tick: fx.state.tick, kind: 'engine_flare' });
    fx.step(1 / 120);
    assert.equal(warning().telegraph, true);
    assert.equal(warning().telegraphKind, 'engine_flare');
  } finally {
    fx.restore();
  }
});
