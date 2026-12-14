import test from 'node:test';
import assert from 'node:assert/strict';

import { createHud } from '../src/ui/hud.js';
import { createBus } from '../src/core/eventBus.js';
import { FIRST_TRADE_CONTRACT_SOURCE } from '../src/data/economyContractTemplates.js';

// The onboarding "Dock at Helios" course is authored at the berth anchor, and docking is measured
// to that anchor (within 20 units, at 12 m/s or less). updateObjectiveArrow used to swap every
// station-bound waypoint's own fix for the station's live centre, so a player hand-flying the
// diamond stopped against the hull ~65 units out, outside the dock gate, with no prompt. These
// tests drive the real flight HUD and read the arrow the player meets: its projected seat and its
// accessible distance must both come from the authored berth anchor, while a station-bound
// waypoint with no fix of its own still follows the live station centre.
//
// Production DOM shim mirrors test/objective-edge-arrow.test.mjs (itself mirroring
// test/hud-g-lag.test.mjs and test/hud-contact-roster-keyed-rows.test.mjs).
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
    // The plate stacks report production-anchor boxes; everything unmeasured reports a zero box,
    // which plateBox() rejects, so this fixture invents no extra obstacles for the arrow.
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
    clearRect() {}, fillRect() {}, strokeRect() {}, beginPath() {}, arc() {},
    fill() {}, stroke() {}, moveTo() {}, lineTo() {}, closePath() {},
  };
  return new Proxy(target, {
    get(obj, key) { return key in obj ? obj[key] : () => {}; },
    set(obj, key, value) { obj[key] = value; return true; },
  });
}

// Mounts the real flight HUD at 1920x1080 with the player at the world origin. worldToScreen is a
// north-up chase stand-in: world +X is screen right, world +Z is screen down, everything projects
// on screen, so an in-camera arrow's transform is the projected waypoint exactly.
function mountArrowFixture() {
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
    innerWidth: 1920,
    innerHeight: 1080,
    devicePixelRatio: 1,
    addEventListener() {},
    removeEventListener() {},
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
  };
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
    world: { currentSectorId: 'sector_helios_prime', scanPings: {} },
    fuel: { current: 100, max: 100 },
  };

  const helpers = {
    worldToScreen: (point, out) => {
      const o = out || {};
      o.x = 960 + (point?.x || 0);
      o.y = 540 + (point?.z || 0);
      o.onScreen = true;
      return o;
    },
  };

  const bus = createBus();
  const hud = createHud({ bus, state, helpers });

  return {
    doc,
    player,
    state,
    hud,
    bus,
    arrow: () => hudRoot.querySelector('.sf-objarrow'),
    addStation(stationId, pos, name = 'Helios Station') {
      const station = {
        id: `entity:${stationId}`, type: 'station', alive: true, pos: { ...pos },
        data: { stationId, name },
      };
      state.entities.set(station.id, station);
      state.entityList.push(station);
      return station;
    },
    step(dt = 1 / 60) {
      clockMs += dt * 1000;
      state.simTime += dt;
      state.tick += 1;
      hud.frame(dt);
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

function arrowSeat(arrow) {
  const transform = arrow.style.transform || '';
  const match = /translate3d\((-?[\d.]+)px,(-?[\d.]+)px,0\)/.exec(transform);
  assert.ok(match, `the arrow carries a projected seat, got ${transform}`);
  return { x: Number(match[1]), y: Number(match[2]) };
}

// The real berth offset for the opening Helios hull: the authored anchor sits 65 units off the
// station centre. Centre (0, 300) -> anchor (0, 235), player at the origin.
const STATION_CENTRE = { x: 0, z: 300 };
const BERTH_ANCHOR = { x: 0, z: 235 };

test('the onboarding "Dock at Helios" arrow points at the berth anchor, not the station centre', () => {
  const fx = mountArrowFixture();
  try {
    fx.addStation('station_helios', STATION_CENTRE);
    assert.equal(Math.hypot(BERTH_ANCHOR.x - STATION_CENTRE.x, BERTH_ANCHOR.z - STATION_CENTRE.z), 65,
      'fixture models the 65-unit hull stop the player met');
    // Exactly the waypoint src/systems/onboarding.js buildOnboardingObjectiveWaypoint authors for
    // the dock beat: onboarding:true, stationId, markerId 'onboarding:berth', pos = berth anchor.
    fx.state.nav.waypoint = {
      onboarding: true,
      pos: { ...BERTH_ANCHOR },
      label: 'Helios Station',
      reason: 'Dock at Helios Station.',
      markerId: 'onboarding:berth',
      markerKind: 'mission-objective',
      mapLabel: '◆ Objective',
      stationId: 'station_helios',
    };
    fx.step();
    fx.step();
    const arrow = fx.arrow();
    assert.ok(arrow, 'the objective arrow mounts');
    assert.equal(arrow.style.display, 'block', 'the berth objective is painted');
    assert.deepEqual(arrowSeat(arrow), { x: 960, y: 540 + BERTH_ANCHOR.z },
      'the arrow rides the authored berth anchor, where the dock gate is measured');
    assert.notDeepEqual(arrowSeat(arrow), { x: 960, y: 540 + STATION_CENTRE.z },
      'the arrow no longer swaps the berth anchor for the live station centre');
    assert.equal(arrow.querySelector('.sf-objarrow__label').textContent,
      'GOAL · HELIOS STATION · 235 m',
      'the strip quotes the berth distance and hides the unknown ETA instead of printing a dash');
    assert.equal(arrow.getAttribute('aria-label'),
      'Current objective: HELIOS STATION, 235 m',
      'the accessible objective names the berth distance with no placeholder ETA');
  } finally {
    fx.restore();
  }
});

test('the first-trade freight course keeps its authored dock anchor too', () => {
  const fx = mountArrowFixture();
  try {
    fx.addStation('station_helios', STATION_CENTRE);
    fx.state.missions.active = [{
      id: 'freight-1', status: 'active', source: FIRST_TRADE_CONTRACT_SOURCE,
      title: 'Haul the sealed freight', destStationId: 'station_helios',
    }];
    fx.state.ui.trackedMissionId = 'freight-1';
    // src/systems/missions.js _missionWaypoint authors the freight fix at the dock anchor.
    fx.state.nav.waypoint = {
      kind: 'mission',
      missionId: 'freight-1',
      label: 'Helios Station',
      reason: 'Deliver the sealed freight. Dock at the berth.',
      stationId: 'station_helios',
      pos: { ...BERTH_ANCHOR },
    };
    fx.step();
    fx.step();
    const arrow = fx.arrow();
    assert.deepEqual(arrowSeat(arrow), { x: 960, y: 540 + BERTH_ANCHOR.z },
      'the freight arrow keeps the dock anchor the mission authored');
    assert.equal(arrow.getAttribute('aria-label'),
      'Current objective: HELIOS STATION, 235 m',
      'the accessible objective hides the unknown ETA');
  } finally {
    fx.restore();
  }
});

test('a station-bound waypoint with no own fix still follows the live station centre', () => {
  const fx = mountArrowFixture();
  try {
    fx.addStation('station_helios', STATION_CENTRE);
    // Ordinary station-bound mission waypoints may carry no own pos at all.
    fx.state.nav.waypoint = {
      kind: 'mission',
      missionId: 'delivery-9',
      label: 'Helios Station',
      reason: 'Deliver the cargo.',
      stationId: 'station_helios',
    };
    fx.step();
    fx.step();
    const arrow = fx.arrow();
    assert.deepEqual(arrowSeat(arrow), { x: 960, y: 540 + STATION_CENTRE.z },
      'a waypoint with no authored fix follows the station entity');
    assert.equal(arrow.getAttribute('aria-label'),
      'Current objective: HELIOS STATION, 300 m',
      'the distance is measured to the live station centre, with the unknown ETA hidden');
  } finally {
    fx.restore();
  }
});
