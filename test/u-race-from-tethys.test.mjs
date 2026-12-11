// fh2-u-race-from-tethys — the Circuits Gate on the Tethys bypass: flying into the gate
// ring in free flight opens the existing race board (edge-triggered, with the gate
// position passed to the board), and the board says where you arrived from.
import test from 'node:test';
import assert from 'node:assert/strict';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { SECTORS } from '../src/data/sectors.js';
import { mountRacingHud } from '../src/ui/racingHud.js';
import { raceBoardScreen, raceGateSite } from '../src/ui/screens/raceBoard.js';
import { takeRacingLaunch } from '../src/ui/racingLaunch.js';
import { fakeDom, textLines } from './helpers/fake-dom.mjs';

// Tethys origin on the 4096 lattice is (3*4096, 2*4096); the gate sits at sector-local
// (-450, 980), the west end of the old racer's bypass lane.
const GATE_GLOBAL = { x: 3 * 4096 - 450, z: 2 * 4096 + 980 };

test('the gate is a Tethys place in sector data, resolved to its global ring', () => {
  const tethys = SECTORS.find((s) => s.id === 'sector_tethys_junction');
  const poi = (tethys.pois || []).find((p) => p.id === 'poi_tethys_race_gate');
  assert.ok(poi, 'Tethys carries the Circuits Gate place');
  assert.deepEqual(poi.pos, { x: -450, z: 980 });
  const site = raceGateSite();
  assert.equal(site.sectorId, 'sector_tethys_junction');
  assert.equal(site.poiId, 'poi_tethys_race_gate');
  assert.deepEqual(site.global, GATE_GLOBAL);
});

// --- flight HUD harness (the crucible-gate test's fake DOM) ------------------------------
function installHudDom() {
  class FakeClassList {
    constructor(owner) { this.owner = owner; this.values = new Set(); }
    add(...vs) { for (const v of vs) this.values.add(v); this._sync(); }
    remove(...vs) { for (const v of vs) this.values.delete(v); this._sync(); }
    contains(v) { return this.values.has(v); }
    _sync() { this.owner.className = [...this.values].join(' '); }
  }
  class FakeElement {
    constructor(tagName = 'div') {
      this.tagName = String(tagName).toUpperCase();
      this.children = [];
      this.parentNode = null;
      this.classList = new FakeClassList(this);
      this.attributes = new Map();
      this.style = {};
      this.textContent = '';
      this.id = '';
      this.className = '';
      this.hidden = false;
      this.disabled = false;
      this.title = '';
      this.dataset = {};
      this._listeners = new Map();
      this.type = '';
    }
    setAttribute(k, v) { this.attributes.set(k, String(v)); if (k === 'id') this.id = String(v); }
    getAttribute(k) { return this.attributes.has(k) ? this.attributes.get(k) : null; }
    appendChild(child) {
      if (child.parentNode) child.parentNode.removeChild(child);
      child.parentNode = this;
      this.children.push(child);
      return child;
    }
    append(...nodes) { for (const n of nodes) this.appendChild(n); }
    replaceChildren(...nodes) {
      for (const c of this.children) c.parentNode = null;
      this.children = [];
      for (const n of nodes) this.appendChild(n);
    }
    removeChild(child) {
      this.children = this.children.filter((c) => c !== child);
      child.parentNode = null;
      return child;
    }
    remove() { if (this.parentNode) this.parentNode.removeChild(this); }
    addEventListener(type, fn) {
      const list = this._listeners.get(type) || [];
      list.push(fn);
      this._listeners.set(type, list);
    }
    blur() { this._blurred = true; }
    focus() { document.activeElement = this; }
    click(ev = { detail: 1 }) { for (const fn of this._listeners.get('click') || []) fn(ev); }
  }
  const head = new FakeElement('head');
  const body = new FakeElement('body');
  const byId = new Map();
  const previous = globalThis.document;
  globalThis.document = {
    head,
    body,
    createElement: (tag) => new FakeElement(tag),
    getElementById: (id) => byId.get(id) || null,
    querySelector: () => null,
  };
  const origAppend = head.appendChild.bind(head);
  head.appendChild = (child) => {
    const el = origAppend(child);
    if (child.id) byId.set(child.id, child);
    return el;
  };
  return { restore() { globalThis.document = previous; } };
}

// --- race board mount harness (the rc-472 test's board document) -------------------------
function matchSimple(node, sel) {
  if (!node || typeof node !== 'object' || !node.tagName) return false;
  let rest = sel.trim();
  const tagM = rest.match(/^([a-zA-Z*][\w-]*)/);
  if (tagM) {
    if (tagM[1] !== '*' && String(node.tagName).toLowerCase() !== tagM[1].toLowerCase()) return false;
    rest = rest.slice(tagM[1].length);
  }
  while (rest.length) {
    let m;
    if ((m = rest.match(/^\.([\w-]+)/))) {
      if (!node.classList?.contains?.(m[1])) return false;
    } else if ((m = rest.match(/^#([\w-]+)/))) {
      if (node.id !== m[1]) return false;
    } else if ((m = rest.match(/^\[([\w-]+)(?:\s*=\s*["']?([^"'\]]*)["']?)?\]/))) {
      const value = node.getAttribute?.(m[1]);
      if (value == null || (m[2] !== undefined && value !== m[2])) return false;
    } else return false;
    rest = rest.slice(m[0].length);
  }
  return true;
}
function queryAll(root, sel) {
  const out = [];
  for (const part of sel.split(',')) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const scoped = trimmed.match(/^:scope\s*>\s*(.+)$/);
    if (scoped) {
      for (const child of root.children || []) if (matchSimple(child, scoped[1].trim())) out.push(child);
      continue;
    }
    const visit = (node) => {
      for (const child of node.children || []) {
        if (matchSimple(child, trimmed)) out.push(child);
        visit(child);
      }
    };
    visit(root);
  }
  return out;
}
function boardDocument() {
  const doc = fakeDom();
  const make = (tag) => {
    const node = doc._make(tag);
    node.nodeType = 1;
    node.ownerDocument = doc;
    node.replaceChildren = (...children) => {
      for (const old of node.children) old.parentNode = null;
      node.children.length = 0;
      node.append(...children);
    };
    node.querySelector = (sel) => queryAll(node, sel)[0] || null;
    node.querySelectorAll = (sel) => queryAll(node, sel);
    node.contains = (other) => { let p = other; while (p) { if (p === node) return true; p = p.parentNode; } return false; };
    return node;
  };
  doc.createElement = make;
  doc.createElementNS = (_ns, tag) => make(tag);
  return doc;
}

test('flying into the gate opens the board once per entry, passing the gate position', () => {
  const dom = installHudDom();
  let hud;
  try {
    const player = { id: 1, alive: true, pos: { x: 0, z: 0 }, rot: 0, vel: { x: 0, z: 0 } };
    const state = {
      mode: 'flight',
      simTime: 10,
      ui: { docked: false },
      render: { photoMode: { active: false } },
      entities: new Map([[1, player]]),
      playerId: 1,
      missions: { active: [] },
      settings: { gameplay: {}, video: {} },
      world: { currentSectorId: 'sector_tethys_junction' },
      run: null,
    };
    const pushed = [];
    hud = mountRacingHud({
      root: document.createElement('div'),
      state,
      bus: { on: () => () => {}, emit() {} },
      screens: { isOpen: () => false, pushScreen: (id) => pushed.push(id) },
    });
    assert.ok(hud);

    // Somewhere else in Tethys: nothing opens.
    hud.frame(state);
    assert.deepEqual(pushed, []);

    // The same global point under another sector's name is not the gate.
    player.pos = { ...GATE_GLOBAL };
    state.world.currentSectorId = 'sector_helios_prime';
    state.simTime += 0.2;
    hud.frame(state);
    assert.deepEqual(pushed, [], 'the gate only counts inside Tethys');

    // Fly through the gate in Tethys: the board opens, arrival carrying the gate position.
    state.world.currentSectorId = 'sector_tethys_junction';
    state.simTime += 0.2;
    hud.frame(state);
    assert.deepEqual(pushed, ['raceBoard']);
    assert.equal(raceBoardScreen._gateArrival.poiId, 'poi_tethys_race_gate');
    assert.equal(raceBoardScreen._gateArrival.sectorId, 'sector_tethys_junction');
    assert.deepEqual(raceBoardScreen._gateArrival.pos, GATE_GLOBAL);

    // Staying inside the ring does not reopen it.
    state.simTime += 0.2;
    hud.frame(state);
    state.simTime += 0.2;
    hud.frame(state);
    assert.deepEqual(pushed, ['raceBoard']);

    // Leave and fly back through: it opens again.
    player.pos = { x: GATE_GLOBAL.x + 500, z: GATE_GLOBAL.z };
    state.simTime += 0.2;
    hud.frame(state);
    player.pos = { ...GATE_GLOBAL };
    state.simTime += 0.2;
    hud.frame(state);
    assert.deepEqual(pushed, ['raceBoard', 'raceBoard']);
  } finally {
    hud?.dispose();
    dom.restore();
  }

  // The board consumes the arrival: it names the gate on mount, then clears the hand-off.
  const previousDocument = globalThis.document;
  const doc = boardDocument();
  globalThis.document = doc;
  try {
    takeRacingLaunch();
    const state = createGameState(4242);
    state.mode = 'menu';
    raceBoardScreen._fit = { starter: 'starter_hitch', drive: 'standard', raceMode: 'time-trial', raceDifficulty: 'club' };
    const root = doc.createElement('div');
    raceBoardScreen.mount(root, { state, bus: createBus(), screenManager: { popScreen() {} } });
    const lines = textLines(root);
    assert.ok(
      lines.some((line) => line.includes('Circuits Gate') && line.includes('Tethys bypass')),
      'board opened from the gate says where the pilot arrived',
    );
    assert.equal(raceBoardScreen._gateArrival, null, 'arrival hand-off consumed on mount');
    raceBoardScreen.unmount();
    assert.equal(raceBoardScreen._arrivedGate, null, 'unmount clears the shown arrival');
  } finally {
    try { raceBoardScreen.unmount(); } catch { /* already unmounted */ }
    globalThis.document = previousDocument;
  }
});
