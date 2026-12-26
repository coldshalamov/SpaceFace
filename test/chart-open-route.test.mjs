import test from 'node:test';
import assert from 'node:assert/strict';
import { createBus } from '../src/core/eventBus.js';
import { createUiInput } from '../src/ui/input.js';
import { takeMapOpenIntent } from '../src/ui/mapAuthority.js';
import { applyMapOpenIntentToView, chartScreen, levelForZoom } from '../src/ui/chart/chartScreen.js';
import { createEntityLinks } from '../src/ui/entityLinks.js';
import { MAP_PRESET_SPAN_WU } from '../src/ui/chart/chartInput.js';
import { sectorLocalToGlobalForSector } from '../src/data/sectorCoordinates.js';

class Target {
  constructor() { this.listeners = new Map(); }
  addEventListener(type, fn) { const rows = this.listeners.get(type) || []; rows.push(fn); this.listeners.set(type, rows); }
  removeEventListener(type, fn) { this.listeners.set(type, (this.listeners.get(type) || []).filter(row => row !== fn)); }
  dispatch(type, event) { for (const fn of this.listeners.get(type) || []) fn(event); }
}

test('M and N open the same chart with ship and system framing through the keyboard route', () => {
  const previousDoc = globalThis.document, previousWindow = globalThis.window;
  const doc = new Target(), win = new Target();
  doc.body = { tagName: 'BODY' }; doc.activeElement = doc.body;
  doc.documentElement = { classList: { add() {}, remove() {} } };
  doc.getElementById = () => null;
  globalThis.document = doc; globalThis.window = win;
  const sectorId = 'sector_tethys_junction';
  const playerPos = sectorLocalToGlobalForSector({ x: 300, z: 100 }, sectorId);
  const state = { mode: 'flight', ui: {}, settings: {}, playerId: 1,
    entities: new Map([[1, { id: 1, pos: playerPos }]]),
    world: { currentSectorId: sectorId },
    nav: { waypoint: { sectorId: 'sector_helios_prime', label: 'Remote objective' } } };
  const opened = [];
  const manager = { isOpen: () => false, top: () => null,
    pushScreen(id) { opened.push({ id, intent: takeMapOpenIntent(state) }); return true; } };
  const input = createUiInput({ state, bus: createBus(), registry: { get: () => null } }, manager);
  const press = key => doc.dispatch('keydown', { key, code: `Key${key.toUpperCase()}`, target: doc.body,
    preventDefault() {}, stopPropagation() {} });
  try {
    press('m'); press('n');
    assert.deepEqual(opened.map(row => row.id), ['galaxyMap', 'galaxyMap']);
    assert.equal(opened[0].intent.focus, 'local');
    assert.equal(opened[1].intent.focus, 'system');
    assert.equal(opened[1].intent.sectorId, sectorId);
    const view = applyMapOpenIntentToView({}, opened[1].intent, state);
    assert.equal(view.zoom, 2, 'a remote objective cannot replace the system view with galaxy scale');
    const priorCtx = chartScreen._ctx, priorCamera = chartScreen._camera;
    try {
      chartScreen._ctx = { state };
      const camera = chartScreen._adoptCameraFromLegacyView(state, view);
      assert.deepEqual(camera.focusGlobal, sectorLocalToGlobalForSector({ x: 0, z: 0 }, sectorId));
      assert.equal(camera.spanWU, chartScreen._systemSpan() || MAP_PRESET_SPAN_WU.system);
    } finally { chartScreen._ctx = priorCtx; chartScreen._camera = priorCamera; }
  } finally {
    input.dispose(); globalThis.document = previousDoc; globalThis.window = previousWindow;
  }
});

// Minimal DOM the real entityLinks drawer builds with: elements, classes, attributes,
// children and click listeners — enough for the delegated link click and the apron verb.
class FakeEl {
  constructor(tag) {
    this.tagName = String(tag).toUpperCase();
    this.children = [];
    this.parentNode = null;
    this._text = '';
    this._attrs = new Map();
    this._classes = new Set();
    this._listeners = new Map();
    this.isConnected = true;
    this.inert = false;
    this.classList = {
      add: (...cs) => cs.forEach((c) => this._classes.add(c)),
      remove: (...cs) => cs.forEach((c) => this._classes.delete(c)),
      contains: (c) => this._classes.has(c),
    };
  }
  get className() { return [...this._classes].join(' '); }
  set className(v) { this._classes = new Set(String(v).split(/\s+/).filter(Boolean)); }
  get textContent() { return this._text + this.children.map((c) => c.textContent).join(''); }
  set textContent(v) {
    this._text = v == null ? '' : String(v);
    for (const c of this.children) c.parentNode = null;
    this.children = [];
  }
  get innerHTML() { return this._html || ''; }
  set innerHTML(v) { this._html = String(v); }
  get firstElementChild() { return this.children[0] || null; }
  appendChild(c) { c.parentNode = this; this.children.push(c); return c; }
  removeChild(c) { this.children = this.children.filter((x) => x !== c); c.parentNode = null; return c; }
  setAttribute(k, v) { this._attrs.set(k, String(v)); }
  getAttribute(k) { return this._attrs.has(k) ? this._attrs.get(k) : null; }
  removeAttribute(k) { this._attrs.delete(k); }
  addEventListener(t, fn) { const rows = this._listeners.get(t) || []; rows.push(fn); this._listeners.set(t, rows); }
  removeEventListener(t, fn) { this._listeners.set(t, (this._listeners.get(t) || []).filter((r) => r !== fn)); }
  dispatch(t, ev) { for (const fn of this._listeners.get(t) || []) fn(ev); }
  matches() { return false; }
  querySelector() { return null; }
  querySelectorAll() { return []; }
  closest() { return null; }
  focus() {}
}

function findButton(root, text) {
  if (root.tagName === 'BUTTON' && root.textContent === text) return root;
  for (const c of root.children) { const hit = findButton(c, text); if (hit) return hit; }
  return null;
}

test('a real entity link opens the chart framed on its place through mapAuthority', () => {
  const previousDoc = globalThis.document, previousWindow = globalThis.window;
  const screensRoot = new FakeEl('div');
  const screenRoot = new FakeEl('div');
  screensRoot.querySelector = (sel) => (sel.includes('aria-modal') ? screenRoot : null);
  const doc = {
    createElement: (tag) => new FakeEl(tag),
    getElementById: (id) => (id === 'screens' ? screensRoot : null),
    body: new FakeEl('body'),
    activeElement: null,
  };
  doc.activeElement = doc.body;
  globalThis.document = doc; globalThis.window = {};
  // The pilot stands in Helios; the tapped place is Tethys, one jump away.
  const state = { mode: 'flight', ui: {}, settings: {}, playerId: 1,
    entities: new Map([[1, { id: 1, pos: { x: 0, z: 0 } }]]),
    world: { currentSectorId: 'sector_helios_prime' },
    nav: { waypoint: null, route: null }, missions: { active: [] } };
  const opened = [];
  const manager = { hasScreen: (id) => id === 'galaxyMap' || id === 'ship', top: () => null,
    pushScreen(id) { opened.push({ id, intent: takeMapOpenIntent(state) }); return true; },
    getActiveScreenDef: () => null };
  const bus = createBus();
  const routes = [];
  bus.on('ui:entityRoute', (p) => routes.push(p));
  let links = null;
  try {
    links = createEntityLinks({ state, bus, screenManager: manager });
    // The ordinary route: click the tagged place link, then the dossier's chart verb.
    const link = new FakeEl('button');
    link.setAttribute('data-entity', 'sector:sector_tethys_junction');
    link.closest = () => link;
    screensRoot.dispatch('click', { target: link, preventDefault() {}, stopPropagation() {} });
    assert.equal(links.isOpen(), true, 'the real link opens the sector dossier');
    bus.emit('ui:screenTop', { id: 'ship' });
    assert.equal(links.isOpen(), true, 'refreshing the same screen keeps its dossier');
    const chart = new FakeEl('div');
    screensRoot.querySelector = () => chart;
    bus.emit('ui:screenTop', { id: 'galaxyMap' });
    assert.equal(links.isOpen(), false, 'a screen swap closes the dossier even while paused');
    screensRoot.querySelector = () => screenRoot;
    screensRoot.dispatch('click', { target: link, preventDefault() {}, stopPropagation() {} });
    const verb = findButton(screenRoot, 'Open on the Chart');
    assert.ok(verb, 'the dossier offers the chart verb for a chart route');

    verb.dispatch('click', {});
    assert.equal(links.isOpen(), false, 'the drawer closes as the chart takes over');
    assert.deepEqual(routes.map((r) => r.route.focus), ['sector:sector_tethys_junction'],
      'the routeFollower contract event still fires');
    assert.deepEqual(opened.map((r) => r.id), ['galaxyMap'], 'the chart opens through the one authority');
    assert.ok(opened[0].intent, 'the open carries a named-place intent, not a bare push');
    assert.equal(opened[0].intent.sectorId, 'sector_tethys_junction');
    assert.equal(opened[0].intent.focus, 'galaxy', 'an off-sector place opens at galaxy framing');
    assert.equal(opened[0].intent.source, 'entityLinks');

    const view = applyMapOpenIntentToView({}, opened[0].intent, state);
    assert.equal(levelForZoom(view.zoom), 'galaxy');
    assert.equal(view.cams.galaxy.cx, 3, 'galaxy cam centres on the Tethys node');
    assert.equal(view.cams.galaxy.cy, 2);
  } finally {
    if (links) links.destroy();
    globalThis.document = previousDoc; globalThis.window = previousWindow;
  }
});

