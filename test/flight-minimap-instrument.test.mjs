// The flight minimap is the HUD's one scope on every device. These tests mount the real
// instrument (createFlightMinimap) on a real game state and the real event bus, then drive it
// the way the game does: the HUD's scope task calls draw(), the combat and sector systems emit
// on the bus, and a click or a tap lands on the scope.
import test from 'node:test';
import assert from 'node:assert/strict';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { core } from '../src/core/coreSystem.js';
import { world as worldSystem } from '../src/systems/world.js';
import { combat as combatSystem } from '../src/systems/combat.js';
import { scalarHitToDamagePacket } from '../src/combat/damage.js';
import { resolveFlightGuidance } from '../src/ui/hud.js';
import { berthAnchorFor } from '../src/ui/berthOffer.js';
import { formatDistance } from '../src/ui/units.js';
import { buildOnboardingObjectiveWaypoint } from '../src/systems/onboarding.js';
import { createFlightMinimap } from '../src/ui/chart/chartMinimap.js';

// --- a small DOM: enough element, canvas and document for the instrument ---------------------

function canvasContext(draws, canvas) {
  const gradient = () => ({ addColorStop() {} });
  const target = {
    strokeRect: (x, y, w, h) => { if (h === 23) canvas.lastBorder = { x, y, w, h }; },
    fillText: text => draws.words.push(String(text)),
    rotate: radians => { draws.angle = radians; },
    moveTo: (x, y) => {
      if (x === 0 && y === -3.8) draws.diamonds++;
      if (x === 11 && y === -5) draws.threats.push(draws.angle);
    },
    measureText: (text) => ({ width: String(text).length * 6 }),
    createLinearGradient: gradient,
    createRadialGradient: gradient,
    createPattern: () => null,
    getImageData: () => ({ data: new Uint8ClampedArray(4) }),
    getLineDash: () => [],
  };
  return new Proxy(target, {
    get(obj, key) { return key in obj ? obj[key] : () => {}; },
    set(obj, key, value) { obj[key] = value; return true; },
  });
}

class FakeElement {
  constructor(doc, tagName) {
    this.ownerDocument = doc;
    this.tagName = String(tagName).toUpperCase();
    this.nodeType = 1;
    this.children = [];
    this.parentNode = null;
    this.attributes = {};
    this.dataset = {};
    this.listeners = {};
    this.hidden = false;
    this.style = { setProperty(name, value) { this[name] = value; } };
    this.className = '';
    this.rect = { left: 0, top: 0, width: 360, height: 204 };
    this.width = 300;
    this.height = 150;
    this._text = null;
    const el = this;
    this.classList = {
      add(...names) { const set = new Set(el.className.split(/\s+/).filter(Boolean)); for (const n of names) set.add(n); el.className = [...set].join(' '); },
      remove(...names) { el.className = el.className.split(/\s+/).filter((n) => n && !names.includes(n)).join(' '); },
      contains(name) { return el.className.split(/\s+/).includes(name); },
      toggle(name, force) { const on = force ?? !this.contains(name); if (on) this.add(name); else this.remove(name); return on; },
    };
  }
  get firstChild() { return this._text || this.children[0] || null; }
  get textContent() { return (this._text ? this._text.nodeValue : '') + this.children.map((c) => c.textContent).join(''); }
  set textContent(value) {
    this.children.length = 0;
    this._text = { nodeType: 3, nodeValue: String(value ?? ''), nextSibling: null, get textContent() { return this.nodeValue; } };
  }
  appendChild(child) {
    if (child && child.nodeType === 3) { this._text = child; return child; }
    child.parentNode = this; this.children.push(child); return child;
  }
  append(...kids) { for (const kid of kids) this.appendChild(kid); }
  removeChild(child) { const i = this.children.indexOf(child); if (i >= 0) this.children.splice(i, 1); child.parentNode = null; return child; }
  setAttribute(name, value) { this.attributes[name] = String(value); }
  getAttribute(name) { return Object.prototype.hasOwnProperty.call(this.attributes, name) ? this.attributes[name] : null; }
  hasAttribute(name) { return Object.prototype.hasOwnProperty.call(this.attributes, name); }
  removeAttribute(name) { delete this.attributes[name]; }
  addEventListener(name, fn) { (this.listeners[name] ||= []).push(fn); }
  removeEventListener(name, fn) { this.listeners[name] = (this.listeners[name] || []).filter((f) => f !== fn); }
  dispatch(name, event = {}) { for (const fn of [...(this.listeners[name] || [])]) fn({ preventDefault() {}, stopPropagation() {}, target: this, ...event }); }
  click() { this.dispatch('click', { clientX: 0, clientY: 0 }); }
  getBoundingClientRect() { this.reads = (this.reads || 0) + 1; return { ...this.rect, right: this.rect.left + this.rect.width, bottom: this.rect.top + this.rect.height, x: this.rect.left, y: this.rect.top }; }
  getContext() { return this.tagName === 'CANVAS' ? canvasContext(this.ownerDocument.draws, this) : null; }
  querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
  querySelectorAll(selector) {
    const classes = selector.split('.').filter(Boolean);
    const out = [];
    const walk = (node) => {
      for (const child of node.children) {
        if (classes.every((c) => child.classList.contains(c))) out.push(child);
        walk(child);
      }
    };
    walk(this);
    return out;
  }
}

function installDom({ touch = false } = {}) {
  const saved = { document: globalThis.document, window: globalThis.window, ResizeObserver: globalThis.ResizeObserver };
  globalThis.ResizeObserver = class {
    constructor(fn) { this.fn = fn; }
    observe(el) {
      el.resize = (width, height) => {
        Object.assign(el.rect, { width, height });
        this.fn([{ target: el, contentRect: el.rect }]);
      };
    }
    disconnect() {}
  };
  const doc = {
    draws: { words: [], diamonds: 0, threats: [] },
    createElement: (tag) => new FakeElement(doc, tag),
    createTextNode: (text) => ({ nodeType: 3, nodeValue: String(text), nextSibling: null, get textContent() { return this.nodeValue; } }),
  };
  doc.documentElement = new FakeElement(doc, 'html');
  if (touch) doc.documentElement.setAttribute('data-sf-mobile-flight', '1');
  doc.body = new FakeElement(doc, 'body');
  const win = { devicePixelRatio: 1, innerWidth: touch ? 390 : 1920, innerHeight: touch ? 844 : 1080 };
  doc.defaultView = win;
  globalThis.document = doc;
  globalThis.window = win;
  return () => Object.assign(globalThis, saved);
}

// --- a real flight: the game state, the core entity index, the world and the bus -------------

function flight() {
  const state = createGameState(4242);
  const bus = createBus();
  const helpers = {};
  const ctx = { state, bus, helpers, registry: null };
  core.init(ctx);
  const world = Object.assign(Object.create(worldSystem), {});
  world.init(ctx);
  world.newGame();
  // The live damage router: a hit on the player reaches the minimap as the router's own combat:damage.
  Object.create(combatSystem).init(ctx);
  const player = helpers.spawnEntity({ type: 'ship', team: 1, pos: { x: 120, z: -40 }, radius: 4, mass: 12, hull: 100, hullMax: 100 });
  state.playerId = player.id;
  player.isPlayer = true;
  state.mode = 'flight';
  state.simTime = 10;
  state.settings.video = { ...(state.settings.video || {}), motionReduce: true };
  return { state, bus, helpers, player };
}

function mount(options) {
  const restore = installDom(options);
  const run = flight();
  const minimap = createFlightMinimap({ state: run.state, bus: run.bus });
  document.body.appendChild(minimap.el);
  const dial = minimap.el.querySelector('.sf-radar');
  const canvas = minimap.el.querySelector('.sf-flight-chart');
  return { ...run, minimap, dial, canvas, restore };
}

function rangeOf(canvas) {
  const match = /range (\d+(?:\.\d+)?) (k?m)/.exec(canvas.getAttribute('aria-label') || '');
  assert.ok(match, `the scope announces its range: ${canvas.getAttribute('aria-label')}`);
  return Number(match[1]) * (match[2] === 'km' ? 1000 : 1);
}

test('a nearby trade hub opens its deck plan and berth while Survey keeps the whole area', () => {
  const fx = mount();
  try {
    fx.canvas.resize(318, 187);
    fx.helpers.spawnEntity({
      type: 'station', pos: { x: 0, z: 60 }, radius: 42, mass: 1000,
      data: { name: 'Helios Station', stationId: 'station_helios', dockRadius: 90,
        archetypeGlb: 'place_station_trade_hub', collisionProxy: 'skin:place_station_trade_hub' },
    });
    fx.minimap.draw(true);
    const local = rangeOf(fx.canvas);
    assert.ok(local < 250, 'the opening port needs room to show its decks');
    assert.match(document.draws.words.join(' '), /Helios Station/);
    assert.match(document.draws.words.join(' '), /Berth|Mooring/);
    fx.dial.dispatch('click', { clientX: 4, clientY: 4 });
    assert.ok(rangeOf(fx.canvas) > 2000, 'survey is never constrained by harbour zoom');
  } finally {
    fx.minimap.destroy();
    fx.restore();
  }
});

test('Incoming has its own row, leaving the scope and its tap target intact', () => {
  for (const [width, height] of [[210, 120], [96, 96], [84, 84]]) {
    const fx = mount({ touch: width === 96 });
    try {
      fx.canvas.resize(width, height);
      const strip = fx.minimap.el.querySelector('.sf-flight-chart__incoming');
      assert.equal(strip.parentNode, fx.minimap.el);
      assert.equal(strip.hidden, true);
      const backing = [fx.canvas.width, fx.canvas.height];
      for (const jobs of [['skirmish'], Array(6).fill('reach')]) {
        fx.bus.emit('encounter:castAnnounced', { jobs });
        fx.minimap.draw(true);
        assert.equal(strip.hidden, false);
        const { x, y, w, h } = strip.lastBorder;
        assert.ok(x >= 0 && y >= 0 && x + w <= width && y + h <= 30);
        assert.equal(fx.canvas.lastBorder, undefined);
        assert.deepEqual([fx.canvas.width, fx.canvas.height], backing);
        fx.state.simTime += 6;
        fx.minimap.draw(true);
        assert.equal(strip.hidden, true);
      }
      fx.bus.emit('encounter:castAnnounced', { jobs: ['reach'] });
      fx.minimap.draw(true);
      fx.dial.dispatch('click', { clientX: 4, clientY: 4 });
      assert.equal(fx.dial.getAttribute('aria-pressed'), 'true');
      fx.bus.emit('run:started', {});
      assert.equal(strip.hidden, true);
    } finally {
      fx.minimap.destroy();
      fx.restore();
    }
  }
});

test('a touch phone gets the same minimap: the scope draws, a tap with no ping on it switches range in place', () => {
  const fx = mount({ touch: true });
  try {
    assert.ok(fx.canvas, 'the minimap canvas is mounted inside the scope on a touch phone');
    assert.equal(fx.canvas.parentNode, fx.dial);
    fx.canvas.resize(96, 96);
    fx.minimap.draw(true);
    assert.match(fx.canvas.getAttribute('aria-label'), /^Flight minimap, range /);
    assert.equal(fx.dial.getAttribute('aria-pressed'), 'false');
    const tactical = rangeOf(fx.canvas);
    const backing = [fx.canvas.width, fx.canvas.height];

    fx.dial.dispatch('click', { clientX: 4, clientY: 4 });
    assert.equal(fx.dial.getAttribute('aria-pressed'), 'true', 'the tap switches to wide survey range');
    assert.match(fx.dial.getAttribute('aria-label'), /wide survey range/);
    assert.ok(rangeOf(fx.canvas) > tactical, 'survey reads farther than tactical');
    assert.deepEqual([fx.canvas.width, fx.canvas.height], backing, 'survey uses the same backing as tactical');
    assert.equal(fx.minimap.el.classList.contains('sf-radar-wrap--expanded'), false, 'no second panel opens');

    let clicks = 0;
    fx.dial.addEventListener('click', () => { clicks += 1; });
    fx.dial.dispatch('keydown', { key: 'Enter' });
    assert.equal(clicks, 1, 'Enter activates the focused scope through the same click a tap sends');
    assert.equal(fx.dial.getAttribute('aria-pressed'), 'false', 'Enter switches back for keyboard and controller');
    fx.dial.dispatch('keydown', { key: ' ' });
    assert.equal(clicks, 2, 'Space activates the focused scope through the same click a tap sends');
    assert.equal(fx.dial.getAttribute('aria-pressed'), 'true', 'Space toggles the range exactly like a tap');
  } finally {
    fx.minimap.destroy();
    fx.restore();
  }
});

test('a click on an unresolved ping sets its course through the bus; the sector change resets survey', () => {
  const fx = mount();
  try {
    const sectorId = String(fx.state.world.currentSectorId);
    fx.state.world.scanPings = {
      ...(fx.state.world.scanPings || {}),
      [sectorId]: [{ id: 'signal:4242-minimap', pos: { x: fx.player.pos.x + 20, z: fx.player.pos.z }, kind: 'unknown' }],
    };
    const courses = [];
    fx.bus.on('ui:setCourse', (course) => courses.push(course));
    fx.minimap.draw(true);
    // The ship sits at the scope's centre; the ping 20 world units away is within a finger of it.
    fx.dial.dispatch('click', { clientX: 180, clientY: 102 });
    assert.equal(courses.length, 1, 'the ping under the pointer sets a course');
    assert.equal(courses[0].targetEntityId, 'signal:4242-minimap');
    assert.equal(courses[0].label, 'Unresolved contact');
    assert.equal(fx.dial.getAttribute('aria-pressed'), 'false', 'a course hit does not also switch range');

    fx.dial.dispatch('click', { clientX: 20, clientY: 190 });
    assert.equal(courses.length, 1, 'an empty click sets no course');
    assert.equal(fx.dial.getAttribute('aria-pressed'), 'true');
    fx.bus.emit('swarm:arenaEntered', { sectorId: 'sector_vesta_forge', enterEpoch: 1 });
    assert.equal(fx.dial.getAttribute('aria-pressed'), 'false', 'a Swarm arena enter resets the departed sector survey');
    fx.dial.dispatch('click', { clientX: 20, clientY: 190 });
    fx.bus.emit('sector:enter', { sectorId });
    assert.equal(fx.dial.getAttribute('aria-pressed'), 'false', 'a sector enter resets it too');
  } finally {
    fx.minimap.destroy();
    fx.restore();
  }
});

test('a hostile on the scope is announced with its clock bearing and a fresh stamp', () => {
  const fx = mount();
  try {
    const hostile = fx.helpers.spawnEntity({
      type: 'ship', team: 3, pos: { x: fx.player.pos.x, z: fx.player.pos.z + 300 }, radius: 6, mass: 10, hull: 50, hullMax: 50,
      data: { ai: { forcePlayerTarget: true } },
    });
    assert.ok(hostile.alive);
    fx.minimap.draw(true);
    const label = fx.canvas.getAttribute('aria-label');
    assert.match(label, /Nearest hostile at (\d+) o'clock, bearing (\d+) degrees\./);
    // +Z reads up on the scope: a hostile straight ahead in Z sits at twelve o'clock.
    assert.match(label, /at 12 o'clock, bearing 0 degrees/);
    assert.equal(fx.canvas.getAttribute('data-bearing-sim'), '10');

    fx.bus.emit('mode:changed', { mode: 'menu' });
    assert.doesNotMatch(fx.canvas.getAttribute('aria-label'), /Nearest hostile/, 'leaving flight clears the course');
    assert.equal(fx.canvas.getAttribute('data-bearing-sim'), null);
  } finally {
    fx.minimap.destroy();
    fx.restore();
  }
});

test('a hull hit from combat tightens the scope to the fight range; destroy leaves the bus', () => {
  const fx = mount();
  try {
    fx.minimap.draw(true);
    const calm = rangeOf(fx.canvas);
    const hostile = fx.helpers.spawnEntity({
      type: 'ship', team: 3, pos: { x: fx.player.pos.x + 200, z: fx.player.pos.z }, radius: 6, mass: 10, hull: 50, hullMax: 50,
    });
    const hullHits = [];
    fx.bus.on('combat:damage', (p) => { if (p && p.targetId === fx.state.playerId) hullHits.push(p.hullDamage); });
    // The hostile's round lands on the player's hull through the live damage router.
    fx.helpers.routeCombatDamage({
      attackerId: hostile.id,
      targetId: fx.state.playerId,
      packet: {
        ...scalarHitToDamagePacket({ damage: 12, damageType: 'kinetic', pos: { x: fx.player.pos.x + 4, z: fx.player.pos.z } }),
        flags: { allowAnyTarget: true },
      },
      origin: { kind: 'weapon', weaponId: 'wpn_autocannon_s', sourceEntityId: hostile.id },
    });
    assert.ok(hullHits.length === 1 && hullHits[0] > 0, `the router reports a hull hit on the player (${hullHits})`);
    fx.state.simTime += 0.1;
    fx.minimap.draw(true);
    const fight = rangeOf(fx.canvas);
    assert.ok(fight < calm, `a hull hit reads at the fight range (${fight} < ${calm})`);

    fx.minimap.destroy();
    assert.doesNotThrow(() => fx.bus.emit('sector:enter', { sectorId: 'x' }), 'a destroyed minimap is off the bus');
    assert.equal(fx.canvas.getAttribute('aria-label'), 'Flight minimap.');
  } finally {
    fx.restore();
  }
});

test('the opening tracker names the rock once while the scope keeps its diamond and spoken fix', () => {
  const restore = installDom();
  const { state, bus, player } = flight();
  const pos = { x: player.pos.x + 120, z: player.pos.z + 60 };
  state.nav.waypoint = buildOnboardingObjectiveWaypoint({ key: 'rope', line: 'Catch the loose rock.' },
    { label: 'Loose rock', pos });
  const map = createFlightMinimap({ state, bus }, () => resolveFlightGuidance(state));
  const canvas = map.el.querySelector('.sf-flight-chart');
  try {
    document.draws.words.length = 0;
    document.draws.diamonds = 0;
    map.draw(true);
    assert.ok(document.draws.diamonds > 0);
    assert.match(canvas.getAttribute('aria-label'), /Objective loose rock, /i);
    assert.doesNotMatch(document.draws.words.join(' '), /loose rock/i);
  } finally {
    map.destroy();
    restore();
  }
});

test('scope keeps the berth diamond and announces the shared sample without a second port caption', () => {
  const restore = installDom();
  const { state, bus, helpers, player } = flight();
  const hub = helpers.spawnEntity({
    type: 'station', pos: { x: 480, z: 100 }, radius: 90, mass: 1000,
    data: { stationId: 'test_berth', name: 'Rim Depot', collisionProxy: 'station_ring_hub', corridorBearingDeg: 135 },
  });
  const anchor = berthAnchorFor(hub, player);
  assert.notDeepEqual(anchor, hub.pos);
  state.nav.waypoint = buildOnboardingObjectiveWaypoint({ key: 'dock', line: 'Dock at Rim Depot.' },
    { label: 'Rim Depot', pos: anchor, stationId: hub.data.stationId });
  let view = resolveFlightGuidance(state);
  const map = createFlightMinimap({ state, bus }, () => view);
  const canvas = map.el.querySelector('.sf-flight-chart');
  try {
    for (let i = 0; i < 2; i++) {
      const expected = formatDistance(Math.hypot(anchor.x - player.pos.x, anchor.z - player.pos.z));
      view = resolveFlightGuidance(state);
      player.pos.x += 130; // the scope's staggered tick sees a newer pose than the tracker
      document.draws.words.length = 0;
      document.draws.diamonds = 0;
      map.draw(true);
      assert.ok(document.draws.diamonds > 0);
      assert.ok(canvas.getAttribute('aria-label').includes('Objective RIM DEPOT, ' + expected),
        canvas.getAttribute('aria-label'));
      assert.doesNotMatch(document.draws.words.join(' '), /Rim Depot/i);
    }
  } finally {
    map.destroy();
    restore();
  }
});

for (const [width, height] of [[261, 136], [353, 184], [96, 96]]) {
  test(`${width}x${height} scope keeps a close attack bearing over a crowded cell and leaves the contact field clear`, () => {
    const fx = mount({ touch: width === 96 });
    try {
      fx.canvas.resize(width, height);
      fx.player.data = { weapons: [{ range: 900 }] };
      fx.minimap.draw(true);
      const { draws } = document;
      assert.deepEqual(draws.threats, []);
      for (let i = 12; i >= 0; --i) {
        fx.helpers.spawnEntity({
          type: 'ship', team: 3, pos: { x: fx.player.pos.x + i, z: fx.player.pos.z + 40 + i },
          radius: 4, mass: 10, hull: 50, hullMax: 50, data: { ai: { forcePlayerTarget: true } },
        });
      }
      fx.state.simTime += 1;
      fx.minimap.draw(true);
      assert.match(fx.canvas.getAttribute('aria-label'), /at 12 o'clock/);
      assert.deepEqual(draws.threats, [-Math.PI / 2], 'one tooth points up at the nearest attacker');
      assert.ok(!draws.words.some(word => /HOSTILE|FRIENDLY|CARGO/.test(word)), 'no permanent lock legend');
      const reads = fx.canvas.reads;
      fx.minimap.draw(true);
      assert.equal(fx.canvas.reads, reads, 'steady drawings use the measured canvas size');
      if (width > 96) {
        const open = fx.minimap.el.querySelector('.sf-flight-chart__open');
        const survey = fx.minimap.el.querySelector('.sf-flight-chart__range');
        assert.match(open.getAttribute('aria-label'), /Open sector chart/);
        survey.click();
        assert.equal(survey.getAttribute('aria-pressed'), 'true');
      }
      assert.deepEqual([fx.canvas.width, fx.canvas.height], [width, height].map(n => Math.round(1.75 * n)),
        'a 1x display supersamples fine navigation marks without changing the logical scope');
    } finally {
      fx.minimap.destroy();
      fx.restore();
    }
  });
}
