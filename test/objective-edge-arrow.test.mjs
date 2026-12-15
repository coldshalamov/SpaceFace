import test from 'node:test';
import assert from 'node:assert/strict';

import {
  createHud,
  objectiveTravelReadout,
} from '../src/ui/hud.js';
import { resolveObjectiveEdgePlacement } from '../src/ui/hudEdgeMarkerPlacement.js';
import { createBus } from '../src/core/eventBus.js';
import { pumpUiFrame } from '../src/ui/uiFrameClock.js';

// Pin for the off-screen objective arrow (D135 seam). The edge cue must agree with the radar's
// fixed north-up convention: world +Z is screen UP and world +X is screen LEFT, the chase camera
// never yaws, and a goal behind the player must guide toward its true world bearing instead of the
// perspective-mirrored one. Production DOM shim (mirrors test/hud-g-lag.test.mjs, which mirrors
// test/hud-contact-roster-keyed-rows.test.mjs).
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
    this.offsetWidth = 1;
  }
  get className() { return this._className; }
  get parentElement() { return this.parentNode?.nodeType === 1 ? this.parentNode : null; }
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
  append(...children) { children.forEach((child) => this.appendChild(child)); }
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
  prepend(child) { child.parentNode = this; this.children.unshift(child); return child; }
  removeChild(child) {
    const i = this.children.indexOf(child);
    if (i >= 0) this.children.splice(i, 1);
    if (child.parentNode === this) child.parentNode = null;
    return child;
  }
  remove() { if (this.parentNode) this.parentNode.removeChild(this); }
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
    if (name.startsWith('data-')) delete this.dataset[dataKey(name.slice(5))];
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
  getBoundingClientRect() {
    // The two plate stacks report honest production-anchor boxes; everything unmeasured reports a
    // zero box, which plateBox() rejects — this fixture must not invent extra obstacles for the
    // edge arrow to dodge.
    if (this.classList.contains('sf-leftstack')) {
      return { x: 0, y: 0, top: 0, left: 0, right: 300, bottom: 1020, width: 300, height: 1020 };
    }
    if (this.classList.contains('sf-rightdock')) {
      return { x: 1620, y: 560, top: 560, left: 1620, right: 1920, bottom: 1080, width: 300, height: 520 };
    }
    return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0 };
  }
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

// Mounts the real flight HUD at 1920x1080 with the player at the world origin. `worldToScreen`
// stands in for the chase camera; the edge-math path (resolveObjectiveEdgePlacement) never reads
// it, so an off-screen stub only has to report onScreen:false honestly.
function mountArrowFixture({ worldToScreen, viewport = [1920, 1080] } = {}) {
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const prevPerf = globalThis.performance;
  const prevGetComputedStyle = globalThis.getComputedStyle;

  const doc = new HudDocument();
  const hudRoot = doc.createElement('div');
  hudRoot.id = 'hud';
  doc.body.appendChild(hudRoot);
  const toastsLane = doc.createElement('div');
  toastsLane.id = 'toasts';
  doc.body.appendChild(toastsLane);

  globalThis.document = doc;
  globalThis.window = {
    innerWidth: viewport[0],
    innerHeight: viewport[1],
    devicePixelRatio: 1,
    addEventListener() {},
    removeEventListener() {},
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
  };
  // The obstacle snapshot has a 100 ms floor (2c50e11639); a fixture clock that never advances
  // would pin every publish after the first, so `advance()` moves it on demand.
  let clockMs = 1000;
  globalThis.performance = { now: () => clockMs };
  globalThis.getComputedStyle = (element) => ({
    display: element?.style?.display === 'none' ? 'none' : (element?.style?.display || 'block'),
    visibility: element?.style?.visibility || 'visible',
    opacity: element?.style?.opacity || '1',
    getPropertyValue: () => '',
  });

  const player = {
    id: 'player',
    type: 'ship',
    team: 1,
    pos: { x: 0, z: 0 },
    vel: { x: 0, z: 0 },
    angle: 0,
    angVel: 0,
    hull: 100,
    hullMax: 100,
    shield: 60,
    shieldMax: 60,
    cap: 100,
    capMax: 100,
    data: { defId: 'hitch', weapons: [], combat: { lockProgress: 0, lockTarget: null } },
  };

  const state = {
    mode: 'flight',
    playerId: 'player',
    simTime: 0,
    tick: 0,
    entities: new Map([[player.id, player]]),
    entityList: [player],
    player: {
      targetId: null,
      credits: 0,
      cargo: { items: {}, usedVolume: 0, capVolume: 40 },
      weaponRange: 900,
      heat: 0,
    },
    settings: {
      ui: { overviewOpen: false },
      accessibility: { colorblindMode: 'none', reducedMotion: true, reducedFlash: true },
      gameplay: {}, controls: {}, audio: {}, graphics: {},
    },
    ui: { radarRange: 4000, trackedMissionId: null },
    input: { actions: {}, pointerScreen: { active: true, x: 960, y: 540 } },
    missions: { active: [] },
    story: { beatIndex: -1 },
    nav: {},
    world: { currentSectorId: 'helios', scanPings: {} },
    fuel: { current: 100, max: 100 },
  };

  const helpers = {
    worldToScreen: worldToScreen || ((point, out) => {
      const o = out || {};
      o.x = 960 + (point?.x || 0);
      o.y = 540 + (point?.z || 0);
      o.onScreen = true;
      return o;
    }),
  };

  const bus = createBus();
  const hud = createHud({ bus, state, helpers });

  return {
    doc,
    player,
    state,
    hud,
    bus,
    toastsLane,
    arrow: () => hudRoot.querySelector('.sf-objarrow'),
    step(dt = 1 / 60) {
      clockMs += dt * 1000;
      state.simTime += dt;
      state.tick += 1;
      hud.frame(dt);
    },
    // Content invalidations now only mark the lane dirty (5e64b404ed) and obstacle snapshots
    // respect a 100 ms floor (2c50e11639); a caller that wants the new geometry in this turn
    // advances the fixture clock past the floor and asks the HUD to place.
    place(ms = 250) {
      clockMs += ms;
      hud.flushReceiptLane();
    },
    restore() {
      if (typeof hud.destroy === 'function') hud.destroy();
      globalThis.document = prevDoc;
      globalThis.window = prevWin;
      globalThis.performance = prevPerf;
      globalThis.getComputedStyle = prevGetComputedStyle;
    },
  };
}

for (const [viewport, originX, originY, phone] of [
  [[960, 540], 499, 248, false],
  [[390, 844], 149, 424, true],
]) test(`a Swarm incoming warning clears the visible crate label at ${viewport.join('×')}`, () => {
  const fx = mountArrowFixture({
    viewport,
    worldToScreen: (point, out = {}) => Object.assign(out, {
      x: originX + point.x, y: originY + 12 * point.z, onScreen: true,
    }),
  });
  try {
    fx.doc.defaultView = globalThis.window;
    if (phone) fx.doc.documentElement.setAttribute('data-sf-mobile-flight', '1');
    const createElement = fx.doc.createElement.bind(fx.doc);
    fx.doc.createElement = (tag) => {
      const el = createElement(tag);
      Object.defineProperties(el, {
        offsetWidth: { get: () => el.classList.contains('sf-fp') ? 248 : 1 },
        offsetHeight: { get: () => el.classList.contains('sf-fp') ? 54 : 0 },
      });
      return el;
    };
    const crate = { id: 'crate', type: 'asteroid', alive: true, pos: { x: 30, z: 0 },
      data: { swarmFloorPad: { kind: 'crate', label: 'THE CRATE · 950', fitPreview: 'Fits a random compatible gun' } } };
    const incoming = { id: 'incoming', type: 'projectile', alive: true, pos: { x: 40, z: 1 } };
    fx.state.run = { kind: 'survival', ruleset: 'swarm', phase: 'active' };
    // 00ea9e25d49 invalidates the pad cache on membership changes. Publish both live views.
    fx.state.entities.set(incoming.id, incoming);
    fx.state.entityList.push(incoming);
    fx.bus.emit('ai:telegraph', { phase: 'incoming_mass', entityId: incoming.id, targetId: fx.player.id });
    fx.step(1 / 30);
    const tell = fx.doc.querySelector('.sf-tell--INCOMING');
    const center = () => {
      const parts = tell.style.transform.match(/translate(?:3d)?\((-?[.\d]+)px,\s*(-?[.\d]+)px/);
      assert.ok(parts, 'the live chip receives a screen placement');
      return parts.slice(1).map(Number);
    };
    assert.equal(tell.hidden, false);
    assert.match(tell.textContent, /INCOMING.*Sidestep or send it back/);
    // dbe362bec1c0 replaced the old "38 px above the projected body" seat with an edge-pinned
    // chip on desktop (the ship body never carries a callout); e81947f841a3 then reserved the
    // phone chip's wrapped 76 px height, so its on-screen seat lifts clear of the right dock.
    assert.equal(tell.classList.contains('is-edge'), !phone,
      'a desktop tell is pinned to the viewport edge; a phone tell rides the body seat');
    assert.deepEqual(center(), phone ? [189, 370] : [772, 96],
      'the chip takes its current normal seat while there is no crate');

    fx.state.entities.set(crate.id, crate);
    fx.state.entityList.push(crate);
    fx.step(1 / 30);
    const [pad] = fx.hud.getFloorPadLabelRects();
    assert.ok(pad, 'the visible priced crate publishes its actual label bounds');
    const clearOfPad = () => {
      const [x, y] = center();
      const compact = tell.classList.contains('is-compact');
      const halfWidth = compact ? 42 : 120;
      const halfHeight = compact ? 12 : 15;
      return x + halfWidth <= pad.x || x - halfWidth >= pad.x + pad.w
        || y + halfHeight <= pad.y || y - halfHeight >= pad.y + pad.h;
    };
    assert.ok(clearOfPad(), 'the active warning clears the crate on the same update that shows it');
    const seated = center();
    const crateSeat = { ...pad };
    fx.step(1 / 30);
    assert.deepEqual(center(), seated, 'the warning holds its settled position');
    assert.deepEqual(fx.hud.getFloorPadLabelRects(), [crateSeat], 'the crate does not move in response to the warning');

    crate.pos.z = (seated[1] + 26 - originY) / 12;
    fx.step(1 / 30);
    assert.notDeepEqual(pad, crateSeat, 'the visible crate follows its moved body');
    assert.ok(clearOfPad(), 'the moving crate is reserved on the frame that updates its seat');
  } finally {
    fx.restore();
  }
});

function readAngleRad(arrow) {
  const transform = arrow.querySelector('.sf-objarrow__glyph')?.style.transform || '';
  const rotation = /rotate\(([^)]+)rad\)/.exec(transform);
  return rotation ? Number(rotation[1]) : null;
}

function edgePresentation(arrow) {
  return {
    display: arrow.style.display,
    onScreenClass: arrow.classList.contains('sf-objarrow--onscreen'),
    edgeClass: arrow.classList.contains('sf-objarrow--edge'),
    edge: arrow.dataset.edge || null,
    transform: arrow.style.transform,
    angleRad: readAngleRad(arrow),
    label: arrow.querySelector('.sf-objarrow__label').textContent,
    aria: arrow.getAttribute('aria-label'),
  };
}

test('flight text obstacles omit deferred captions and include visible captions', () => {
  const fx = mountArrowFixture();
  const deferred = fx.doc.createElement('div');
  deferred.style.opacity = '0';
  deferred.getBoundingClientRect = () => ({ left: 40, top: 90, right: 240, bottom: 120, width: 200, height: 30 });
  fx.doc.body.appendChild(deferred);
  try {
    assert.equal(fx.hud.registerExternalFlightCaption(deferred), true);
    fx.place();
    assert.equal(fx.hud.getFlightTextObstacles().some((row) => row.owner === 'flight-caption'), false,
      'a no-room deferred discovery does not claim world-label space while transparent');

    let rectReads = 0;
    const visibleCaption = fx.doc.createElement('div');
    visibleCaption.getBoundingClientRect = () => {
      rectReads += 1;
      return { left: 240, top: 90, right: 440, bottom: 120, width: 200, height: 30 };
    };
    fx.doc.body.appendChild(visibleCaption);
    assert.equal(fx.hud.registerExternalFlightCaption(visibleCaption), true);
    fx.place();
    const visible = fx.hud.getFlightTextObstacles().find((row) => row.owner === 'flight-caption');
    assert.deepEqual(visible && [visible.left, visible.top, visible.right, visible.bottom], [240, 90, 440, 120],
      'a live caption reserves its actual box');
    const readsAfterRefresh = rectReads;
    fx.hud.getFlightTextObstacles();
    assert.equal(rectReads, readsAfterRefresh, 'reading the published snapshot does not touch the DOM');

    visibleCaption.style.visibility = 'hidden';
    fx.hud.refreshExternalFlightCaption(visibleCaption);
    fx.place();
    assert.equal(fx.hud.getFlightTextObstacles().some((row) => row.owner === 'flight-caption'), false,
      'CSS-hidden captions are omitted on the next cached refresh');
  } finally {
    fx.restore();
  }
});

test('the decision deck beside the HUD reserves the complete response stack for edge markers', () => {
  const fx = mountArrowFixture();
  const deck = fx.doc.createElement('div');
  deck.id = 'sf-prompt-deck';
  deck.getBoundingClientRect = () => ({
    left: 1490, top: 26, right: 1900, bottom: 412, width: 410, height: 386,
  });
  fx.doc.body.appendChild(deck);
  try {
    fx.bus.emit('hud:receiptGeometryChanged');
    fx.place();
    const decision = fx.hud.getFlightTextObstacles().find(row => row.owner === 'decision');
    assert.equal(decision?.bottom, 412);
    deck.hidden = true;
    fx.bus.emit('hud:receiptGeometryChanged');
    fx.place();
    assert.ok(!fx.hud.getFlightTextObstacles().some(row => row.owner === 'decision'));
  } finally {
    fx.restore();
  }
});

test('active entering receipt reserves its measured box while transparent', () => {
  const fx = mountArrowFixture();
  const receipt = fx.doc.createElement('div');
  receipt.className = 'sf-toast sf-toast--info';
  receipt.style.opacity = '0';
  receipt.getBoundingClientRect = () => ({
    left: 40, top: 90, right: 240, bottom: 130, width: 200, height: 40,
  });
  fx.toastsLane.appendChild(receipt);
  // This fixture's small selector shim does not parse :not(), so model the production active-card
  // queries explicitly while keeping createHud and its toast listener real.
  fx.toastsLane.querySelector = (selector) => selector.includes('.sf-toast')
    && !receipt.classList.contains('sf-toast--out') ? receipt : null;
  fx.toastsLane.querySelectorAll = (selector) => selector.includes('.sf-toast')
    && !receipt.classList.contains('sf-toast--out') ? [receipt] : [];
  try {
    fx.bus.emit('toast', { text: 'New delivery receipt', kind: 'info' });
    // The HUD stopped listening to bare `toast` when receipt placement was coalesced per paint
    // (eadf3e78b1); the lane now hears the real geometry signal toasts.js emits once the card is
    // in the DOM (invalidateReceiptGeometry → hud:receiptGeometryChanged).
    fx.bus.emit('hud:receiptGeometryChanged', {});
    fx.place();
    const active = fx.hud.getFlightTextObstacles().find((row) => row.owner === 'receipt');
    assert.deepEqual(active && [active.left, active.top, active.right, active.bottom], [40, 90, 240, 130],
      'an entering active receipt reserves its actual box before the opacity transition starts');

    receipt.classList.add('sf-toast--out');
    fx.bus.emit('toast', { text: 'Receipt dismissed', kind: 'info' });
    fx.bus.emit('hud:receiptGeometryChanged', {});
    fx.place();
    assert.equal(fx.hud.getFlightTextObstacles().some((row) => row.owner === 'receipt'), false,
      'a retired receipt releases its box');
  } finally {
    fx.restore();
  }
});

test('an entering visible presentation caption reserves its measured box while transparent', () => {
  const fx = mountArrowFixture();
  const prevSetTimeout = globalThis.setTimeout;
  const prevClearTimeout = globalThis.clearTimeout;
  const prevRaf = globalThis.requestAnimationFrame;
  globalThis.setTimeout = () => 1; // Keep the real caption TTL/fade timers from outliving this DOM fixture.
  globalThis.clearTimeout = () => {};
  // 07b12285d7a moved the fade-in's show class onto the next presented UI frame; the fixture
  // owns the host's rAF and pumps that real clock below, instead of pinning the old synchronous add.
  globalThis.requestAnimationFrame = () => 1;
  const caption = fx.doc.querySelector('.sf-caption');
  caption.style.opacity = '0'; // Models the computed opacity at the first frame of the production fade-in.
  caption.getBoundingClientRect = () => ({
    left: 700, top: 720, right: 1220, bottom: 780, width: 520, height: 60,
  });
  try {
    fx.bus.emit('presentation:caption', { text: 'Impact registered', assertive: false });
    pumpUiFrame();
    fx.place();
    assert.equal(caption.hidden, false);
    assert.equal(caption.classList.contains('show'), true);
    const active = fx.hud.getFlightTextObstacles().find((row) => row.owner === 'caption');
    assert.deepEqual(active && [active.left, active.top, active.right, active.bottom], [700, 720, 1220, 780],
      'a visible entering caption reserves its actual box before the opacity transition starts');
  } finally {
    fx.restore();
    globalThis.setTimeout = prevSetTimeout;
    globalThis.clearTimeout = prevClearTimeout;
    globalThis.requestAnimationFrame = prevRaf;
  }
});

test('an in-camera objective never arms the edge chevron (the diamond owns the mark)', () => {
  const fx = mountArrowFixture({
    worldToScreen: (_point, out) => {
      const o = out || {};
      o.x = 900;
      o.y = 420;
      o.onScreen = true;
      return o;
    },
  });
  try {
    fx.state.nav.waypoint = { kind: 'navigation', label: 'Ore Silo', pos: { x: 0, z: 600 } };
    fx.step();
    fx.step();
    const arrow = fx.arrow();
    assert.ok(arrow, 'the objective arrow mounts with the HUD');
    const view = edgePresentation(arrow);
    assert.equal(view.display, 'block', 'the mark itself stays mounted in world space');
    assert.equal(view.onScreenClass, true, 'an in-camera objective takes the on-screen diamond state');
    assert.equal(view.edgeClass, false, 'the edge chevron state is off');
    assert.equal(view.angleRad, null, 'the in-camera diamond stays unrotated');
    assert.equal(view.transform, 'translate3d(900px,420px,0)',
      'the mark rides the projected world point, not an edge seat');
    assert.equal(view.edge, 'left', 'the label side is still decided for the on-screen diamond');
  } finally {
    fx.restore();
  }
});

test('a top-edge caption clears the tracker even when the chevron alone would fit', () => {
  const fx = mountArrowFixture({
    viewport: [1280, 720],
    worldToScreen: () => ({ x: 380, y: -999, onScreen: false }),
  });
  try {
    const left = fx.doc.querySelector('.sf-leftcontext');
    left.getBoundingClientRect = () => ({
      left: 30, top: 27, right: 336, bottom: 206, width: 306, height: 179,
    });
    fx.state.nav.waypoint = { kind: 'navigation', label: 'Gate to Helios Prime', pos: { x: 800, z: 1000 } };
    fx.bus.emit('hud:receiptGeometryChanged');
    fx.place();
    fx.step();
    const view = edgePresentation(fx.arrow());
    assert.equal(view.edge, 'top');
    const x = Number(/translate3d\(([\d.]+)px/.exec(view.transform)[1]);
    const captionWidth = Math.min(440, Math.max(80, view.label.length * 8));
    assert.ok(x - 5 > 336 && x + 8 - captionWidth / 2 > 336,
      'the entire caption and glyph are clear of the objective panel');
  } finally {
    fx.restore();
  }
});

test('an off-screen objective seats the chevron on the true edge with the direction angle and the tracker label', () => {
  // Goal 600 WU north of the player (+Z). Radar and chase view draw +Z as screen UP, so the
  // chevron must sit on the TOP edge pointing up-screen (-pi/2), carrying the tracker's own
  // distance/ETA wording.
  const fx = mountArrowFixture({
    worldToScreen: () => ({ x: 960, y: -9999, onScreen: false }),
  });
  try {
    fx.state.nav.waypoint = { kind: 'navigation', label: 'Ore Silo', pos: { x: 0, z: 600 } };
    fx.step();
    fx.step();
    const travel = objectiveTravelReadout(fx.state, { pos: { x: 0, z: 600 } });
    assert.equal(travel.distanceText, '600 m');
    assert.equal(travel.etaText, 'ETA —');
    const view = edgePresentation(fx.arrow());
    assert.equal(view.edgeClass, true, 'an off-camera objective takes the edge state');
    assert.ok(!fx.arrow().classList.contains('sf-objarrow--compact'), 'an off-screen bearing names its goal');
    assert.equal(view.onScreenClass, false);
    assert.equal(view.edge, 'top', 'a northern goal seats on the top edge');
    assert.equal(view.transform, 'translate3d(960px,34px,0)',
      'the chevron seats centered on the top margin (1920x1080, 34px inset)');
    assert.ok(view.angleRad != null, 'the edge chevron glyph has a rotation');
    assert.ok(Math.abs(view.angleRad - (-Math.PI / 2)) < 1e-9,
      `the angle must name up-screen toward +Z, got ${view.angleRad}`);
    assert.equal(view.label, `GOAL · ORE SILO · ${travel.distanceText}`,
      'the strip carries the next step and distance with no ETA while the ship is not closing; the placeholder dash is gone');
    assert.doesNotMatch(view.label, /ETA|—/, 'an unknown ETA is hidden entirely');
    assert.equal(view.aria, 'Current objective: ORE SILO, 600 m',
      'the accessible name matches the strip and hides the unknown ETA');
    assert.equal(fx.arrow().title, 'Ore Silo', 'the hover title names the goal');
  } finally {
    fx.restore();
  }
});

test('D135 north-up: flying SOUTH toward the goal seats the chevron on the LOW edge pointing down-screen', () => {
  // The player heading does not steer the cue (the camera never yaws); the world bearing does.
  // A goal ahead while flying south (-Z) must seat at the bottom edge with a positive (down-screen)
  // angle — never mirrored to the top by heading or projection, which is how D135 broke.
  const fx = mountArrowFixture({
    worldToScreen: () => ({ x: 960, y: -9999, onScreen: false }),
  });
  try {
    fx.player.vel.x = 0;
    fx.player.vel.z = -50;
    fx.state.nav.waypoint = { kind: 'navigation', label: 'South Beacon', pos: { x: 0, z: -800 } };
    fx.step();
    fx.step();
    const travel = objectiveTravelReadout(fx.state, { pos: { x: 0, z: -800 } });
    assert.equal(travel.distanceText, '800 m');
    assert.equal(travel.etaText, 'ETA 16s', 'closing flight reports an honest ETA');
    const view = edgePresentation(fx.arrow());
    assert.equal(view.edge, 'bottom', 'a southern goal seats on the low edge');
    assert.notEqual(view.edge, 'top', 'the seat must never mirror to the high edge');
    assert.equal(view.transform, 'translate3d(960px,1046px,0)',
      'the chevron seats on the bottom margin, below screen center');
    assert.ok(view.angleRad != null && Math.abs(view.angleRad - Math.PI / 2) < 1e-9,
      `the angle must point down-screen (+pi/2), got ${view.angleRad}`);
    assert.equal(view.label, `GOAL · SOUTH BEACON · ${travel.distanceText} · ${travel.etaText}`,
      'the strip keeps distance and ETA while the ship is closing');
    assert.equal(view.aria, 'Current objective: SOUTH BEACON, 800 m, ETA 16s',
      'the accessible name carries the same closing ETA');
  } finally {
    fx.restore();
  }
});

test('extreme bearings stay seated on one edge — a nearly-behind goal takes the side edge, never off the corner', () => {
  const w = 1920;
  const h = 1080;
  const margin = 34;
  const player = { pos: { x: 0, z: 0 } };

  // Every bearing of the full circle: the seat stays inside the margin-inset viewport and touches
  // at least one inset boundary (it is ON an edge), and the named edge agrees with its band.
  for (let i = 0; i < 72; i += 1) {
    const theta = (i / 72) * Math.PI * 2;
    const target = { x: 1000 * Math.cos(theta), z: 1000 * Math.sin(theta) };
    const seat = resolveObjectiveEdgePlacement(w, h, player, target);
    assert.ok(seat, `placement exists at bearing ${i}`);
    const eps = 1e-6;
    assert.ok(seat.x >= margin - eps && seat.x <= w - margin + eps,
      `bearing ${i}: x ${seat.x} stays inside the inset viewport`);
    assert.ok(seat.y >= margin - eps && seat.y <= h - margin + eps,
      `bearing ${i}: y ${seat.y} stays inside the inset viewport`);
    const gaps = [seat.x - margin, seat.y - margin, w - margin - seat.x, h - margin - seat.y];
    assert.ok(Math.min(...gaps) <= eps,
      `bearing ${i}: the seat touches an edge (gaps ${gaps.map((g) => g.toFixed(3)).join(',')})`);
    if (seat.edge === 'left') assert.ok(seat.x <= w * 0.28 + eps, `bearing ${i}: left seat rides the left band`);
    else if (seat.edge === 'right') assert.ok(seat.x >= w * 0.72 - eps, `bearing ${i}: right seat rides the right band`);
    else if (seat.edge === 'top') assert.ok(seat.y < h / 2, `bearing ${i}: top seat is the up-screen half`);
    else if (seat.edge === 'bottom') assert.ok(seat.y > h / 2, `bearing ${i}: bottom seat is the down-screen half`);
  }

  // Nearly behind and off to one side: the side band owns the seat (data-edge 'left'/'right'),
  // the seat touches a boundary exactly, and neither coordinate escapes the inset viewport.
  const behindLeft = resolveObjectiveEdgePlacement(w, h, player, { x: 1400, z: -1000 });
  assert.equal(behindLeft.edge, 'left', 'a behind-left goal seats as a left-edge cue');
  assert.ok(behindLeft.x >= margin - 1e-6 && behindLeft.x <= w * 0.28 + 1e-6,
    `the left seat stays in the left band, got x ${behindLeft.x}`);
  assert.ok(Math.abs(behindLeft.y - (h - margin)) < 1e-6,
    'the left-band seat still touches a boundary exactly (never floats off-corner)');

  const behindRight = resolveObjectiveEdgePlacement(w, h, player, { x: -1400, z: -1000 });
  assert.equal(behindRight.edge, 'right', 'a behind-right goal seats as a right-edge cue');
  assert.ok(behindRight.x >= w * 0.72 - 1e-6 && behindRight.x <= w - margin + 1e-6,
    `the right seat stays in the right band, got x ${behindRight.x}`);
  assert.ok(Math.abs(behindRight.y - (h - margin)) < 1e-6,
    'the right-band seat still touches a boundary exactly (never floats off-corner)');

  // Almost directly behind (slightly east): still a real edge seat inside the band, not a corner escape.
  const behind = resolveObjectiveEdgePlacement(w, h, player, { x: 30, z: -1000 });
  assert.equal(behind.edge, 'bottom');
  assert.ok(Math.abs(behind.y - (h - margin)) < 1e-6, 'the nearly-behind seat rides the bottom boundary');
  assert.ok(behind.x > w * 0.28 && behind.x < w * 0.72, 'the nearly-behind seat stays inside the bottom band');

  // The angle keeps naming the true world bearing at the extremes: world east (+X) is screen left.
  // atan2(±0, -1) lands on ±pi — same direction, so compare with wrap-aware angular distance.
  const east = resolveObjectiveEdgePlacement(w, h, player, { x: 1000, z: 0 });
  assert.equal(east.edge, 'left');
  const eastDelta = Math.atan2(Math.sin(east.angleRad - Math.PI), Math.cos(east.angleRad - Math.PI));
  assert.ok(Math.abs(eastDelta) < 1e-9,
    `world east must point screen-left (pi, wrap-aware), got ${east.angleRad}`);
});
