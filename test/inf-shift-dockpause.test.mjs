// SHIFT-10 / SHIFT-52 / SHIFT-41 — dock + pause inference finishes, through the live builders:
//   SHIFT-10  stationDoorGlyphSvg (the dock.js inline People mark — the live owner)
//   SHIFT-52  pauseScreen mount/refresh with the committed docked fact (ui.docked + dockedStationId)
//   SHIFT-41  bus dock:attempt -> dockDenyBanner, state carrying the player/station entities and
//             velocities the sim publishes; the gate is read from the berth manifest, not invented.
import assert from 'node:assert/strict';
import test from 'node:test';

import { stationDoorGlyphSvg } from '../src/ui/station/dock.js';
import { pauseScreen, pauseBerthLine } from '../src/ui/screens/pause.js';
import { pumpUiFrame } from '../src/ui/uiFrameClock.js';
import { voiceArbiter } from '../src/ui/voiceArbiter.js';
import { createBus } from '../src/core/eventBus.js';
import { dockDenyBanner, dockDenyRemedyLine, dockApproachSpeedDeny } from '../src/ui/dockDenyBanner.js';
import { resolveCollisionProxyManifest, resolveDockAnchor } from '../src/data/collisionProxyManifests.js';

// ---------------------------------------------------------------- SHIFT-10 (Bar chip)

test('SHIFT-10: the live People mark carries one rim chip in the lead head, same box, figures intact', () => {
  const svg = stationDoorGlyphSvg('bar');
  assert.match(svg, /data-tab-glyph="people"/, 'bar renders through the inline People mark');
  assert.equal(stationDoorGlyphSvg('people'), svg, 'bar and people are the same live mark');

  // The chip: the lead head is an arc with a gap (M11.96 6.78 … A3 3 0 1 1 … 10.28 5.60),
  // not the closed circle — a silhouette difference, in the same currentColor stroke, so it
  // survives the selected state.
  assert.match(svg, /d="M11\.96 6\.78A3 3 0 1 1 10\.28 5\.60"/, 'one missing chip in the rim of the lead head');
  assert.doesNotMatch(svg, /<circle cx="9\.5"/, 'the lead head rim is no longer closed');
  assert.match(svg, /stroke="currentColor"/, 'chip rides the tab stroke, not a colour of its own');

  // Both figures otherwise intact.
  assert.match(svg, /<circle cx="16\.8" cy="9\.5" r="2\.2"/, 'second figure head intact');
  assert.match(svg, /d="M4 19c\.6-3\.2 2\.7-5 5\.5-5s4\.9 1\.8 5\.5 5"/, 'lead figure body intact');
  assert.match(svg, /d="M15\.8 14\.5c2 \.3 3\.6 1\.8 4\.2 4\.5"/, 'second figure body intact');

  // The dead stationGlyphs glass path is not revived.
  assert.doesNotMatch(svg, /M5\.5 4\.5h13/, 'no glass rim from stationGlyphs.js');

  // Hit box unchanged: same viewBox and the caller-sized square box.
  assert.match(svg, /viewBox="0 0 24 24" width="16" height="16"/, 'default box unchanged');
  assert.match(stationDoorGlyphSvg('bar', 20), /viewBox="0 0 24 24" width="20" height="20"/, 'sized box unchanged');
});

// ---------------------------------------------------------------- SHIFT-52 (berth line)

function installMiniDom() {
  const previous = { document: globalThis.document, window: globalThis.window, requestAnimationFrame: globalThis.requestAnimationFrame, matchMedia: globalThis.matchMedia };
  class Mini {
    constructor(tagName = 'div') {
      this.tagName = String(tagName).toUpperCase(); this.children = []; this.parentElement = null;
      this.attributes = new Map(); this.listeners = new Map(); this._class = new Set(); this._text = '';
      this.hidden = false; this.tabIndex = 0; this.style = { setProperty() {}, removeProperty() {} };
      const owner = this;
      this.classList = { add(...names) { names.forEach((name) => name && owner._class.add(name)); }, remove(...names) { names.forEach((name) => owner._class.delete(name)); }, contains(name) { return owner._class.has(name); } };
      this.dataset = new Proxy(Object.create(null), { set(target, key, value) { target[key] = value; owner.attributes.set('data-' + String(key), String(value)); return true; }, deleteProperty(target, key) { delete target[key]; owner.attributes.delete('data-' + String(key)); return true; } });
    }
    get className() { return [...this._class].join(' '); }
    set className(value) { this._class.clear(); String(value || '').split(/\s+/).forEach((name) => name && this._class.add(name)); }
    get textContent() { return this.children.length ? this.children.map((child) => child.textContent).join('') : this._text; }
    set textContent(value) { this._text = String(value ?? ''); this.children = []; }
    get innerHTML() { return this._text; }
    set innerHTML(value) { if (value === '') this.textContent = ''; }
    getAttribute(name) { return name === 'class' ? this.className : (this.attributes.get(name) ?? null); }
    setAttribute(name, value) { this.attributes.set(name, String(value)); if (name === 'class') this.className = value; }
    removeAttribute(name) { this.attributes.delete(name); }
    appendChild(child) { if (child) { child.parentElement = this; this.children.push(child); } return child; }
    append(...nodes) { nodes.forEach((node) => this.appendChild(node)); }
    replaceChildren(...nodes) { for (const child of this.children) child.parentElement = null; this.children = []; this._text = ''; nodes.forEach((node) => this.appendChild(node)); }
    insertBefore(child) { if (child) { child.parentElement = this; this.children.push(child); } return child; }
    addEventListener(type, listener) { if (!this.listeners.has(type)) this.listeners.set(type, []); this.listeners.get(type).push(listener); }
    removeEventListener() {}
    dispatch(type) { for (const listener of this.listeners.get(type) || []) listener({ target: this, type, preventDefault() {} }); }
    contains(node) { if (node === this) return true; return this.children.some((child) => child.contains && child.contains(node)); }
    focus() { globalThis.document.activeElement = this; }
    blur() {}
    getBoundingClientRect() { return { x: 0, y: 0, left: 0, top: 0, width: 0, height: 0, right: 0, bottom: 0 }; }
    scrollIntoView() {}
    querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
    querySelectorAll(selector) {
      const matches = (node) => {
        if (selector.startsWith('.')) return node.classList.contains(selector.slice(1));
        if (selector.startsWith('#')) return node.getAttribute('id') === selector.slice(1);
        if (selector.startsWith('[')) { const hit = selector.match(/^\[([^=\]]+)(?:=["']?([^"'\]]+)["']?)?\]$/); return !!hit && (hit[2] == null ? node.getAttribute(hit[1]) != null : node.getAttribute(hit[1]) === hit[2]); }
        return node.tagName === selector.toUpperCase();
      };
      const result = [];
      const visit = (node) => { for (const child of node.children) { if (matches(child)) result.push(child); visit(child); } };
      visit(this); return result;
    }
  }
  const body = new Mini('body');
  globalThis.document = { body, documentElement: body, head: new Mini('head'), activeElement: body, createElement: (tag) => new Mini(tag), createElementNS: (ns, tag) => new Mini(tag), getElementById: () => null };
  globalThis.window = { addEventListener() {}, removeEventListener() {}, innerWidth: 1280, innerHeight: 720, spacefaceShell: { quit() {} } };
  globalThis.requestAnimationFrame = (fn) => { fn(0); return 1; };
  globalThis.matchMedia = () => ({ matches: true, addEventListener() {}, removeEventListener() {} });
  return { restore() { globalThis.document = previous.document; globalThis.window = previous.window; globalThis.requestAnimationFrame = previous.requestAnimationFrame; globalThis.matchMedia = previous.matchMedia; } };
}

function pauseCtx(state) {
  return {
    state,
    bus: { emit() {}, on() { return () => {}; } },
    screenManager: { pushScreen() {}, popScreen() {}, hasScreen() { return true; }, top() { return 'pause'; } },
    registry: { get() { return null; } },
  };
}

function pauseBaseState(overrides = {}) {
  return { mode: 'flight', missions: { active: [] }, nav: {}, save: {}, meta: {}, ui: {}, run: { phase: 'inactive' }, ...overrides };
}

function berthNode(root) {
  return root.querySelectorAll('[data-role="pause-berth"]')[0] || null;
}

function resumeButtonOf(root) {
  return root.querySelectorAll('button').find((b) => ['Resume flight', 'Return to station', 'Loading…', 'Departing…'].includes(b.textContent));
}

test('SHIFT-52: pauseBerthLine reads only the committed docked fact and a known station name', () => {
  assert.equal(pauseBerthLine(null), '');
  assert.equal(pauseBerthLine(pauseBaseState()), '', 'airborne carries no berth line');
  assert.equal(pauseBerthLine(pauseBaseState({ ui: { dockedStationId: 'station_helios' } })), '', 'an id without the docked fact is not a berth');
  assert.equal(pauseBerthLine(pauseBaseState({ ui: { docked: true } })), '', 'docked without an id names nothing');
  assert.equal(
    pauseBerthLine(pauseBaseState({ ui: { docked: true, dockedStationId: 'station_nowhere_xyz' } })),
    '', 'an unknown id carries no invented name');
  assert.equal(
    pauseBerthLine(pauseBaseState({ ui: { docked: true, dockedStationId: 'station_helios' } })),
    'Docked at Helios Station', 'authored sector name for the docked station');
  // Runtime-registered berth: name from the live station entity, as the world spawns it.
  const berthEnt = { id: 9, alive: true, type: 'station', data: { stationId: 'berth_long', name: 'Long Berth' } };
  assert.equal(
    pauseBerthLine(pauseBaseState({
      ui: { docked: true, dockedStationId: 'berth_long' },
      entityIndex: { byStationId: new Map([['berth_long', berthEnt]]) },
    })),
    'Docked at Long Berth', 'live entity name for a runtime berth');
});

test('SHIFT-52: the mounted pause sheet shows the berth under the title while docked, and Resume keeps its word', () => {
  const dom = installMiniDom();
  try {
    const root = globalThis.document.createElement('div');
    const state = pauseBaseState();
    const ctx = pauseCtx(state);
    pauseScreen.mount(root, ctx);

    const node = berthNode(root);
    assert.ok(node, 'berth subtitle mounted under the title');
    assert.ok(node.parentElement && node.parentElement.classList.contains('dp-title'), 'subtitle sits in the title column');
    assert.equal(node.textContent, '', 'airborne: no berth line (what was there before stays)');
    assert.equal(node.hidden, true, 'airborne: subtitle hidden');
    assert.equal(resumeButtonOf(root).textContent, 'Resume flight');

    state.ui.docked = true;
    state.ui.dockedStationId = 'station_helios';
    pauseScreen.refresh(ctx);
    assert.equal(node.textContent, 'Docked at Helios Station', 'docked: berth named under the title on refresh');
    assert.equal(node.hidden, false, 'docked: subtitle shown');
    assert.equal(resumeButtonOf(root).textContent, 'Return to station', 'the resume destination word is not replaced');

    state.ui.docked = false;
    state.ui.dockedStationId = null;
    pauseScreen.onShow(ctx);
    pumpUiFrame(0);
    assert.equal(node.textContent, '', 'back in flight: berth line clears on show');
    assert.equal(node.hidden, true, 'back in flight: subtitle hidden again');
    assert.equal(resumeButtonOf(root).textContent, 'Resume flight');
    pauseScreen.onHide(ctx);
  } finally { dom.restore(); }
});

// ---------------------------------------------------------------- SHIFT-41 (brake call)

function heliosStation(dataExtra = {}) {
  return {
    id: 42, alive: true, type: 'station', pos: { x: 0, z: 0 }, rot: 0, radius: 42,
    data: {
      stationId: 'station_helios', name: 'Helios Station', dockRadius: 90,
      collisionProxy: 'station_ring_hub', archetypeGlb: 'place_station_trade_hub',
      ...dataExtra,
    },
  };
}

function playerAtBerth(station, speed) {
  const player = {
    id: 1, type: 'ship', alive: true, radius: 14,
    pos: { x: 0, z: 0 }, vel: { x: speed, z: 0 },
    physicsBody: { mass: 10 }, data: { defId: 'ship_kestrel' },
  };
  const manifest = resolveCollisionProxyManifest(station);
  const anchor = manifest ? resolveDockAnchor(station, manifest, player) : null;
  if (anchor) player.pos = { x: anchor.x, z: anchor.z };
  return { player, manifest, anchor };
}

function speedHarness({ speed = 30, station = heliosStation(), placeAtBerth = true } = {}) {
  const { player, manifest, anchor } = placeAtBerth
    ? playerAtBerth(station, speed)
    : { player: { id: 1, type: 'ship', alive: true, radius: 14, pos: { x: 0, z: 0 }, vel: { x: speed, z: 0 }, physicsBody: { mass: 10 }, data: { defId: 'ship_kestrel' } }, manifest: null, anchor: null };
  const state = {
    simTime: 10,
    playerId: player.id,
    entities: new Map([[player.id, player]]),
    entityIndex: {
      byStationId: new Map([[station.data.stationId, station]]),
      stations: [station],
    },
    entityList: [station],
    factions: {},
    player: {},
  };
  const bus = createBus();
  const arbiter = { ...voiceArbiter };
  arbiter.init({ bus, state });
  const denied = [];
  bus.on('dock:denied', (p) => denied.push(p));
  const banner = Object.assign({}, dockDenyBanner);
  banner.init({ bus, state });
  return { state, bus, get voice() { return arbiter.queue.pending; }, denied, banner, station, manifest, anchor };
}

test('SHIFT-41: an over-gate attempt at a dockable berth is called "Brake before docking"', () => {
  const h = speedHarness({ speed: 30 });
  const gate = h.manifest.docking.berth.speedGate;
  assert.equal(h.anchor.speedGate, gate, 'the anchor gate is the manifest berth gate');
  assert.ok(30 > gate, 'fixture speed is over the manifest gate');

  h.bus.emit('dock:attempt', { stationId: 'station_helios' });
  assert.equal(h.state.ui.dockDeny.reason, 'speed');
  assert.equal(h.state.ui.dockDeny.text, 'Brake before docking.');
  assert.equal(h.state.ui.dockDeny.remedy, `Slow to ${gate} WU/s or less at the berth.`, 'remedy carries the manifest gate, no new threshold');
  assert.equal(h.state.ui.dockDeny.speedGate, gate);
  assert.equal(h.denied.length, 1);
  assert.equal(h.denied[0].reason, 'speed');
  assert.equal(h.denied[0].speedGate, gate);
  assert.equal(h.voice[0].text, 'Brake before docking.', 'one voice line, the brake call');
  h.banner.destroy();
});

test('SHIFT-41: under the gate the same attempt stays silent, and the pure selector agrees', () => {
  const slow = speedHarness({ speed: 5 });
  slow.bus.emit('dock:attempt', { stationId: 'station_helios' });
  assert.equal(slow.state.ui?.dockDeny, undefined, 'under-gate dock attempt surfaces nothing');
  assert.equal(slow.denied.length, 0);
  slow.banner.destroy();

  const fast = speedHarness({ speed: 30 });
  const deny = dockApproachSpeedDeny(fast.state, 'station_helios');
  assert.equal(deny.reason, 'speed');
  assert.equal(deny.speedGate, fast.manifest.docking.berth.speedGate, 'gate reused from the manifest, not invented here');
  fast.banner.destroy();

  assert.equal(dockDenyRemedyLine({}, { reason: 'speed' }), 'Brake before docking.');
  assert.equal(dockDenyRemedyLine({}, { reason: 'speed', speedGate: 12 }), 'Slow to 12 WU/s or less at the berth.');
});

test('SHIFT-41: other denials keep their own reasons even when fast', () => {
  const h = speedHarness({ speed: 30, station: heliosStation({ quarantine: true }) });
  h.bus.emit('dock:attempt', { stationId: 'station_helios' });
  assert.equal(h.state.ui.dockDeny.reason, 'quarantine', 'access refusal wins over the speed call');
  assert.notEqual(h.state.ui.dockDeny.text, 'Brake before docking.');
  assert.match(h.state.ui.dockDeny.remedy, /quarantine seal to lift/);
  h.banner.destroy();
});

test('SHIFT-41: a station with no docking manifest has no gate to invent', () => {
  const plain = {
    id: 7, alive: true, type: 'station', pos: { x: 0, z: 0 }, rot: 0, radius: 34,
    data: { stationId: 'station_plain', name: 'Plain Berth' },
  };
  const h = speedHarness({ speed: 30, station: plain, placeAtBerth: false });
  assert.equal(resolveCollisionProxyManifest(plain)?.docking, undefined, 'plain fixture carries no docking manifest');
  h.bus.emit('dock:attempt', { stationId: 'station_plain' });
  assert.equal(h.state.ui?.dockDeny, undefined, 'no manifest gate, no speed refusal');
  h.banner.destroy();
});
