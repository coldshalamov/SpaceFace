// W2-CRIME-LINE: a crime names itself on the glass the moment heat first moves.
// Sim side: the heat packet carries ids (victimId, rammed, factionId) that survive structuredClone.
// Screen side: suspicionLineText builds the words; the HUD raises one amber 'suspicion' line, even
// in the opening, dedupes a held trigger, and hands over to the red WANTED line at the threshold.
//
// Run: node --test test/heat-suspicion-line.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';

import * as hud from '../src/ui/hud.js';
import { createBus } from '../src/core/eventBus.js';
import { createSimulation } from '../src/core/sim.js';
import { heat, THRESHOLD } from '../src/systems/heat.js';
import { lawSecurity } from '../src/systems/lawSecurity.js';
import { factions } from '../src/systems/factions.js';
import { suspicionLineText } from '../src/ui/wantedReason.js';
import { openingQuiet } from '../src/onboarding/openingQuiet.js';

function makeBus() {
  const handlers = {};
  return {
    on(name, fn) { (handlers[name] || (handlers[name] = [])).push(fn); },
    emit(name, payload) { for (const fn of handlers[name] || []) fn(payload); },
  };
}

function bootHeat() {
  const hauler = { id: 5, type: 'ship', alive: true, team: 2, pos: { x: 80, z: 0 }, factionId: 'faction_civ', data: { shipClass: 'hauler' } };
  const player = { id: 1, type: 'ship', alive: true, team: 0, pos: { x: 0, z: 0 } };
  const entities = new Map([player, hauler].map((e) => [e.id, e]));
  const state = {
    playerId: 1, simTime: 12, mode: 'flight', tick: 720, player: { heat: 0 },
    entities, entityList: [...entities.values()], factions: {}, world: { currentSectorId: 'sector_test' }, run: null,
  };
  const bus = makeBus();
  const sys = Object.create(heat);
  sys.init({ state, bus, registry: { get: () => null } });
  const packets = [];
  bus.on('heat:changed', (p) => packets.push(p));
  return { state, bus, packets };
}

const liveHit = (targetId, extra = {}) => ({
  targetId, attackerId: 1, amount: 8, applied: 8, type: 'kinetic', factionId: 'faction_civ',
  factionLawful: false, targetHostileToPlayer: false, ...extra,
});

test('an unprovoked hit on a hauler carries victimId and rammed, and they survive structuredClone', () => {
  const { bus, packets } = bootHeat();
  bus.emit('combat:damage', liveHit(5));
  assert.equal(packets.length, 1);
  const p = packets[0];
  assert.equal(p.reason, 'unprovoked hit');
  assert.equal(p.victimId, 5);
  assert.equal(p.rammed, false);
  const cloned = structuredClone(p);
  assert.equal(cloned.victimId, 5);
  assert.equal(cloned.rammed, false);
  assert.equal(cloned.reason, 'unprovoked hit');
});

test('a ram carries rammed true; causes without facts carry no extra fields', () => {
  const a = bootHeat();
  a.bus.emit('combat:damage', liveHit(5, { origin: { kind: 'collision' } }));
  assert.equal(a.packets[0].rammed, true);
  const b = bootHeat();
  b.bus.emit('customs:weirBolt', { kind: 'read_bolt' });
  assert.equal(b.packets[0].reason, 'customs weir bolt');
  for (const k of ['victimId', 'rammed', 'factionId']) assert.equal(k in b.packets[0], false, `${k} omitted`);
  const c = bootHeat();
  c.bus.emit('faction:aggro', { factionId: 'faction_scn', isAggro: true });
  assert.equal(c.packets[0].factionId, 'faction_scn');
  assert.equal('victimId' in c.packets[0], false);
});

test('suspicionLineText gives the five lines', () => {
  const state = { entities: new Map([[5, { id: 5, type: 'ship', data: { shipClass: 'hauler' } }]]) };
  assert.equal(suspicionLineText({ reason: 'unprovoked hit', victimId: 5, rammed: false }, state),
    'Fired on a hauler · Security is watching · Hold fire');
  assert.equal(suspicionLineText({ reason: 'unprovoked hit', victimId: 5, rammed: true }, state),
    'Rammed a hauler · Security is watching');
  assert.equal(suspicionLineText({ reason: 'unprovoked hit', victimId: 99, rammed: false }, state),
    'Fired on a ship · Security is watching · Hold fire');
  assert.equal(suspicionLineText({ reason: 'smuggling bust' }, state), 'Contraband found · Security is watching');
  assert.equal(suspicionLineText({ reason: 'customs weir bolt' }, state), 'Ran the customs weir · Security is watching');
  const hostile = suspicionLineText({ reason: 'faction hostile', factionId: 'faction_scn' }, state);
  assert.match(hostile, /^.+ turned hostile · Security is watching$/);
  assert.notEqual(hostile.startsWith('faction_'), true);
  assert.equal(suspicionLineText({ reason: 'evidence expired' }, state), null);
  assert.equal(suspicionLineText({ reason: 'law incident (unlawful_kill)' }, state), null);
});

function mountHudFixture({
  worldToScreen = () => ({ x: 960, y: 540, onScreen: true }),
  targetId = 'selected',
} = {}) {
  const globals = {
    document: globalThis.document,
    window: globalThis.window,
    performance: globalThis.performance,
    getComputedStyle: globalThis.getComputedStyle,
  };
  const document = new HudDocument();
  const root = document.createElement('div');
  root.id = 'hud';
  document.body.appendChild(root);
  globalThis.document = document;
  globalThis.window = {
    innerWidth: 1920,
    innerHeight: 1080,
    devicePixelRatio: 1,
    addEventListener() {},
    removeEventListener() {},
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
  };
  globalThis.performance = { now: () => 1000 };
  globalThis.getComputedStyle = (element) => ({
    display: element?.style?.display === 'none'
      ? 'none'
      : (element?.classList?.contains('sf-overview') ? 'flex' : (element?.style?.display || 'block')),
    getPropertyValue: () => '',
  });

  const player = ship('player', 1, 0, 'Player');
  player.hull = player.hullMax = 140;
  player.shield = player.shieldMax = 55;
  player.armorHp = player.armorMax = 30;
  player.energy = player.energyMax = 80;
  player.fuel = player.fuelMax = 100;
  player.maxSpeed = 140;
  player.data.defId = 'hitch';
  player.data.weapons = [];
  const selected = wreck('selected', 3000, 'Selected Wreck');
  const threat1 = ship('threat-1', 3, 3100, 'Threat One', { forcePlayerTarget: true });
  const threat2 = ship('threat-2', 3, 3200, 'Threat Two', { forcePlayerTarget: true });
  const ally = ship('ally', 1, 3300, 'Wing Ally');
  const otherWreck = wreck('wreck', 3400, 'Other Wreck');
  const ambient1 = ship('ambient-1', 0, 3500, 'Ambient One');
  const ambient2 = ship('ambient-2', 0, 3600, 'Ambient Two');
  const contacts = [selected, threat1, threat2, ally, otherWreck, ambient1, ambient2];
  const entityList = [player, ...contacts];
  const state = {
    mode: 'flight', playerId: player.id, entities: new Map(entityList.map((e) => [e.id, e])), entityList,
    player: {
      targetId: targetId === 'selected' ? selected.id : targetId,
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
    input: { actions: {}, autoFire: false },
    missions: { active: [] },
    story: { beatIndex: -1 },
    nav: {}, world: { currentSectorId: 'helios', scanPings: {} },
    simTime: 0, tick: 0,
    onboarding: { active: true, finished: false, currentBeat: 1, beatDoneAt: { tether: 1 } },
  };
  const bus = createBus();
  const raised = [];
  const cleared = [];
  const alerts = { raise: (r) => { raised.push(r); return r; }, clear: (k) => { cleared.push(k); } };
  const mounted = hud.createHud({
    state,
    bus,
    helpers: { worldToScreen },
  }, alerts);
  return {
    state, player, bus, hud: mounted, document, contacts, raised, cleared,
    restore() {
      mounted.destroy();
      globalThis.document = globals.document;
      globalThis.window = globals.window;
      globalThis.performance = globals.performance;
      globalThis.getComputedStyle = globals.getComputedStyle;
    },
  };
}

function ship(id, team, x, callsign, ai = {}) {
  return {
    id, type: 'ship', alive: true, team, factionId: team === 3 ? 'faction_vael' : null,
    pos: { x, y: 0, z: 0 }, vel: { x: 20, z: 0 }, radius: 12,
    hull: 100, hullMax: 100, shield: 30, shieldMax: 30, armorHp: 20, armorMax: 20,
    data: { callsign, ai: { lawful: false, ...ai }, weapons: [] },
  };
}

function wreck(id, x, callsign) {
  return {
    id, type: 'wreck', alive: true, team: 0,
    pos: { x, y: 0, z: 0 }, vel: { x: 20, z: 0 }, radius: 10,
    data: { callsign, scanned: false },
  };
}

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
    this.rebuildCount = 0;
    this.isConnected = true;
    this.offsetWidth = 1;
  }
  get className() { return this._className; }
  set className(value) { this._className = String(value || ''); this.classList.reset(this._className); }
  get innerHTML() { return this._innerHTML; }
  set innerHTML(value) {
    this._innerHTML = String(value || '');
    if (this.classList.contains('sf-overview') && this._innerHTML === '') this.rebuildCount += 1;
    this.children.length = 0;
    parseMarkup(this, this._innerHTML);
  }
  get textContent() { return this.children.map((child) => child.textContent).join(''); }
  set textContent(value) {
    this._innerHTML = '';
    this.children.length = 0;
    if (value != null && String(value) !== '') this.appendChild(new HudText(String(value)));
  }
  // Fidelity: real appendChild DETACHES first, so appending a live node MOVES it. Without this the
  // shim duplicates any node a reconciler reorders.
  appendChild(child) {
    // A fragment hands over its children (real DOM semantics) and stays empty.
    if (child && child.isFragment) { for (const kid of [...child.children]) this.appendChild(kid); return child; }
    if (child.parentNode) child.parentNode.removeChild(child);
    child.parentNode = this; this.children.push(child); return child;
  }
  insertBefore(child, before) {
    if (child.parentNode) child.parentNode.removeChild(child);
    const index = this.children.indexOf(before);
    child.parentNode = this;
    if (index < 0) this.children.push(child); else this.children.splice(index, 0, child);
    return child;
  }
  replaceChildren(...nodes) {
    for (const kid of [...this.children]) this.removeChild(kid);
    nodes.forEach((node) => this.appendChild(node));
  }
  append(...children) { children.forEach((child) => this.appendChild(child)); }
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
  removeAttribute(name) { this.attributes.delete(name); }
  addEventListener(type, fn) {
    if (!this._listeners.has(type)) this._listeners.set(type, []);
    this._listeners.get(type).push(fn);
  }
  removeEventListener(type, fn) {
    const list = this._listeners.get(type) || [];
    const i = list.indexOf(fn);
    if (i >= 0) list.splice(i, 1);
  }
  click() { for (const fn of this._listeners.get('click') || []) fn({ type: 'click', currentTarget: this, preventDefault() {} }); }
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
  createDocumentFragment() { const fragment = this.createElement('#document-fragment'); fragment.isFragment = true; return fragment; }
  createTextNode(value) { return new HudText(String(value)); }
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
  };
  return new Proxy(target, {
    get(obj, key) { return key in obj ? obj[key] : () => {}; },
    set(obj, key, value) { obj[key] = value; return true; },
  });
}

function packet(over = {}) {
  return {
    value: 0.05, previousValue: 0, threshold: THRESHOLD, wanted: false, reason: 'unprovoked hit',
    victimId: 'ally', rammed: false, ...over,
  };
}
const suspicion = (f) => f.raised.filter((r) => r.key === 'suspicion');

test('the line reaches the alert lane while the opening is quiet', () => {
  const f = mountHudFixture();
  try {
    assert.equal(openingQuiet(f.state), true, 'the fixture is inside the opening');
    f.bus.emit('heat:changed', packet());
    const lines = suspicion(f);
    assert.equal(lines.length, 1);
    assert.equal(lines[0].sev, 'warn');
    assert.equal(lines[0].ttl, 5);
    assert.match(lines[0].text, /^Fired on .+ · Security is watching · Hold fire$/);
  } finally { f.restore(); }
});

test('ten chips inside six seconds are one line; a new victim or a later chip speaks again', () => {
  const f = mountHudFixture();
  try {
    for (let i = 0; i < 10; i += 1) {
      f.state.simTime = 10 + i * 0.5;
      f.bus.emit('heat:changed', packet({ previousValue: i * 0.01, value: (i + 1) * 0.01 }));
    }
    assert.equal(suspicion(f).length, 1, 'one held trigger is one line');
    f.state.simTime = 12;
    f.bus.emit('heat:changed', packet({ victimId: 'threat-1', previousValue: 0.1, value: 0.11 }));
    assert.equal(suspicion(f).length, 2, 'another victim speaks');
    f.state.simTime = 30;
    f.bus.emit('heat:changed', packet({ victimId: 'threat-1', previousValue: 0.11, value: 0.12 }));
    assert.equal(suspicion(f).length, 3, 'after six seconds it may speak again');
  } finally { f.restore(); }
});

test('cooling heat and causes without a line stay quiet', () => {
  const f = mountHudFixture();
  try {
    f.bus.emit('heat:changed', packet({ previousValue: 0.1, value: 0.05 }));
    f.bus.emit('heat:changed', packet({ reason: 'evidence expired' }));
    assert.equal(suspicion(f).length, 0);
  } finally { f.restore(); }
});

test('crossing WANTED clears the suspicion line and raises the WANTED line', () => {
  const f = mountHudFixture();
  try {
    f.bus.emit('heat:changed', packet());
    f.state.player.heat = 0.2;
    f.bus.emit('heat:changed', packet({ value: 0.2, previousValue: 0.14, wanted: true, reason: 'smuggling bust', incident: null }));
    assert.ok(f.cleared.includes('suspicion'));
    assert.equal(suspicion(f).length, 1, 'no new amber line at WANTED');
    assert.ok(f.raised.some((r) => r.key === 'wanted' && r.sev === 'danger'));
  } finally { f.restore(); }
});

// ── grace guard: the opening's ram is an accident by every path ──────────────────────────────
function bootOpening(opening) {
  const sim = createSimulation({ seed: 43117, systems: [lawSecurity, heat, factions] });
  const { state, bus } = sim;
  state.mode = 'flight';
  state.simTime = 30;
  state.world.currentSectorId = 'sector_tethys_junction';
  state.world.sectors = { sector_tethys_junction: { id: 'sector_tethys_junction', factionId: 'faction_scn', security: 0.9, tier: 0 } };
  state.onboarding = opening
    ? { active: true, finished: false, currentBeat: 1, beatDoneAt: { tether: 28 } }
    : { active: false, finished: true, currentBeat: 5, beatDoneAt: { tether: 28, berth: 50, dock: 50 } };
  state.player.heat = 0;
  const player = sim.spawn({ type: 'ship', team: 0, pos: { x: 250, z: 10 }, hull: 200, hullMax: 200, radius: 8 });
  state.playerId = player.id;
  sim.spawn({ type: 'ship', team: 2, factionId: 'faction_scn', pos: { x: 140, z: 0 }, hull: 80, hullMax: 80, radius: 8, data: { ai: { lawful: true } } });
  const victim = sim.spawn({
    type: 'ship', team: 2, factionId: 'faction_free', pos: { x: 80, z: 0 }, hull: 40, hullMax: 40, radius: 8,
    data: { shipClass: 'hauler', ai: { archetype: 'fleeing_trader' } },
  });
  const packets = [];
  bus.on('heat:changed', (p) => packets.push(p));
  return { sim, state, bus, victim, packets };
}

test('grace guard: in the opening a ram and a ram kill add no heat and speak no line; after the dock beat they do', () => {
  for (const opening of [true, false]) {
    const run = bootOpening(opening);
    run.bus.emit('game:started', {});
    run.bus.emit('combat:damage', {
      attackerId: run.state.playerId, targetId: run.victim.id, factionId: 'faction_free', factionLawful: false,
      targetHostileToPlayer: false, applied: 5, origin: { kind: 'collision' }, impactorId: run.state.playerId,
    });
    run.state.simTime += 1;
    run.bus.emit('entity:killed', {
      id: run.victim.id, killerId: run.state.playerId, type: 'ship', pos: { x: 80, z: 0 }, victimClass: 'hauler',
      factionId: 'faction_free', factionLawful: false, targetHostileToPlayer: false, cause: 'ship_collision',
    });
    const lines = run.packets.map((p) => suspicionLineText(p, run.state)).filter(Boolean);
    if (opening) {
      assert.equal(run.state.player.heat, 0, 'no heat in the opening');
      assert.equal(lines.length, 0, 'no suspicion line in the opening');
    } else {
      assert.ok(run.state.player.heat > 0, 'heat after the dock beat');
    }
    run.sim.dispose();
  }
});
