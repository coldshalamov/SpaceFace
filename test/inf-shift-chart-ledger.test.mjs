// SHIFT-64 (Home) + SHIFT-42 (Second hand) — inference ideas landed on existing facts:
//   - the minimap paint, handed a state whose ui.dockedStationId names one of the
//     infrastructure stations, overdraws the shared station glyph's cut-out centre
//     on that station only; no berth tracked, no cut-out anywhere.
//   - the Shipworks slot chooser prints the last legitimate owner on a tracked
//     salvaged component (hold row and fitted row), and stays anonymous for a unit
//     with no tracked provenance. Drives the real createShipStage render through
//     the fake-DOM harness used by the fitted-ranks / worker-fit tests.
import test from 'node:test';
import assert from 'node:assert/strict';

import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { createChartMinimap } from '../src/ui/chart/chartMinimap.js';
import { TACTICAL_MAP_PALETTE } from '../src/ui/map/tacticalMapGrammar.js';
import { createShipStage } from '../src/ui/station/screens/shipworks.js';
import { fakeDom } from './helpers/fake-dom.mjs';
import { buildSlotList } from '../src/systems/ships.js';
import { SHIPS } from '../src/data/ships.js';
import { createAdventurePilot } from '../src/data/pilotAdventure.js';
import { ensureShipjack } from '../src/shipjack/model.js';

const noop = () => {};

// ---------- SHIFT-64: minimap berth cut-out ----------

function recordingCtx(events) {
  const ctx = {
    save: noop, restore: noop, clearRect: noop, strokeRect: noop,
    beginPath: noop, closePath: noop, moveTo: noop, lineTo: noop, arc: noop,
    quadraticCurveTo: noop, rect: noop, clip: noop, fill: noop, stroke: noop,
    rotate: noop, scale: noop, setTransform: noop, setLineDash: noop,
    drawImage: noop, strokeText: noop, fillText: noop,
    measureText: (t) => ({ width: String(t || '').length * 7 }),
    createRadialGradient: () => ({ addColorStop: noop }),
    createConicGradient: () => ({ addColorStop: noop }),
    createPattern: () => ({}),
    translate(x, y) { events.push({ m: 'translate', x, y }); },
    fillRect(x, y, w, h) { events.push({ m: 'fillRect', x, y, w, h, fill: ctx.fillStyle }); },
  };
  return ctx;
}

test('SHIFT-64: docked berth wears the cut-out station glyph, and only that station', () => {
  const events = [];
  let canvasN = 0;
  const fakeDoc = {
    createElement() {
      const mine = canvasN++;
      return {
        width: 0, height: 0, className: '',
        setAttribute: noop, addEventListener: noop,
        getContext: () => (mine === 0 ? recordingCtx(events) : recordingCtx([])),
        getBoundingClientRect: () => ({ left: 0, top: 0, width: 360, height: 204 }),
      };
    },
  };
  const mm = createChartMinimap(fakeDoc, 1, noop);
  assert.ok(mm, 'minimap constructs over the fake doc');

  const state = createGameState(31);
  const basePayload = {
    player: { id: 1, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0 },
    range: 600,
    gunRange: 420,
    lineReach: 390,
    objective: null,
    infrastructure: [
      { entity: { id: 10, type: 'station', pos: { x: 100, z: 0 }, data: { stationId: 'station_home', name: 'Home Port' } }, distanceSq: 100 * 100 },
      { entity: { id: 11, type: 'station', pos: { x: -120, z: 30 }, data: { stationId: 'station_other', name: 'Other Port' } }, distanceSq: 120 * 120 + 30 * 30 },
    ],
    neutral: [], hostile: [], offRangeHostiles: [], ghosts: [], courses: [],
    rocks: [], roomWalls: [], mines: [], activeFields: [], staticHazards: [],
    heatZone: null, targetId: null, blind: false, reducedMotion: false,
    nowMs: 1000, sectorId: '', asteroidVersion: 0, isSwarm: false, expanded: false,
  };
  // The shared station glyph's cut-out: a ground-coloured 3.6px square punched in
  // the hex centre, drawn right after translating to the mark.
  const cutOuts = () => {
    const found = [];
    for (let i = 0; i < events.length; i += 1) {
      const e = events[i];
      if (e.m === 'fillRect' && e.x === -1.8 && e.y === -1.8 && e.w === 3.6 && e.h === 3.6
        && e.fill === TACTICAL_MAP_PALETTE.ground) {
        const t = [...events.slice(0, i)].reverse().find((p) => p.m === 'translate');
        found.push(t);
      }
    }
    return found;
  };
  const scale = (204 * 0.43) / 600;
  const berthPx = { x: 180 - 100 * scale, y: 102 };

  state.ui.dockedStationId = 'station_home';
  mm.paint({ ...basePayload, state });
  let cuts = cutOuts();
  assert.equal(cuts.length, 1, 'exactly one cut-out mooring glyph is drawn');
  assert.ok(Math.abs(cuts[0].x - berthPx.x) < 0.5 && Math.abs(cuts[0].y - berthPx.y) < 0.5,
    `the cut-out sits on the berth station (${cuts[0].x},${cuts[0].y}), not the other port`);

  events.length = 0;
  state.ui.dockedStationId = null;
  mm.paint({ ...basePayload, state, nowMs: 1050 });
  cuts = cutOuts();
  assert.equal(cuts.length, 0, 'no berth tracked (departed): every station keeps the uniform diamond');

  events.length = 0;
  state.ui.dockedStationId = 'station_nowhere';
  mm.paint({ ...basePayload, state, nowMs: 1100 });
  assert.equal(cutOuts().length, 0, 'a berth id matching no station on scope draws no cut-out');
  mm.dispose();
});

// ---------- SHIFT-42: Shipworks prior-owner line ----------

function shipworksDom() {
  const doc = fakeDom();
  const make = doc.createElement;
  const regions = new Map();
  doc.createElement = (tag) => {
    const node = make(tag);
    node.ownerDocument = doc;
    node.hidden = true;
    node.style.removeProperty = (key) => { delete node.style[key]; };
    node.hasAttribute = (key) => node.getAttribute(key) !== null;
    node.removeEventListener = () => {};
    node.remove = () => {};
    node.prepend = (...children) => children.forEach((child) => node.appendChild(child));
    node.insertBefore = (child) => node.appendChild(child);
    node.after = () => {}; node.before = () => {};
    node.replaceChildren = (...children) => { node.children.length = 0; children.forEach((child) => node.appendChild(child)); };
    node.getBoundingClientRect = () => ({ x: 0, y: 0, left: 0, top: 0, width: 0, height: 0, right: 0, bottom: 0 });
    node.getContext = () => null;
    node.contains = (child) => child?.parentNode === node;
    Object.defineProperty(node, 'childElementCount', { get() { return node.children.length; } });
    node.querySelector = (selector) => {
      if (selector === '.sx-sw-circuit') return circuit;
      if (node.className === 'sx-sw-lot-dialog') {
        node.dialogParts ||= new Map();
        if (!node.dialogParts.has(selector)) node.dialogParts.set(selector, doc.createElement('div'));
        return node.dialogParts.get(selector);
      }
      if (node.className.split(/\s+/).includes('sx-sw')) {
        if (!regions.has(selector)) regions.set(selector, doc.createElement('div'));
        return regions.get(selector);
      }
      if (/^\[data-gauge-(?:value|ghost)\]$/.test(selector)) {
        node.gaugeNodes ||= new Map();
        if (!node.gaugeNodes.has(selector)) node.gaugeNodes.set(selector, doc.createElement('span'));
        return node.gaugeNodes.get(selector);
      }
      const attr = selector.match(/^\[(data-(?:buyship|buy|mode))(?:="([^"]*)")?\]$/);
      if (!attr) return null;
      const button = [...node.innerHTML.matchAll(/<button\b[^>]*>/g)]
        .find(([html]) => html.includes(`${attr[1]}="${attr[2] || ''}`));
      if (!button) return null;
      const control = doc.createElement('button');
      for (const [, key, value] of button[0].matchAll(/([\w-]+)="([^"]*)"/g)) control.setAttribute(key, value);
      control.disabled = /\sdisabled(?:\s|>)/.test(button[0]);
      control.parentNode = node;
      control.closest = (sel) => sel === `[${attr[1]}]` ? control : null;
      return control;
    };
    node.fire = async (target) => {
      for (const handler of node.listeners.click || []) await handler({ target, preventDefault() {}, stopPropagation() {} });
    };
    return node;
  };
  doc.createComment = () => doc.createElement('comment');
  doc.createElementNS = (_ns, tag) => doc.createElement(tag);
  doc.documentElement = doc.createElement('html');
  doc.body = doc.createElement('body');
  const circuit = doc.createElement('div');
  circuit.className = 'sx-sw-circuit';
  return { doc, regions, circuit };
}

const SCANNER_DEF = 'mod_cargo_scanner_s';
const SOURCE_VESSEL = 'vessel:shift42:test';
const trackedItem = () => ({
  instanceId: 'mi_tracked_1', defId: SCANNER_DEF,
  provenance: { sourceVesselId: SOURCE_VESSEL, titleAtExtraction: 'disputed' },
});

function mountShipworks({ inventory = [], fittedItem = null } = {}) {
  const keys = ['document', 'window', 'requestAnimationFrame', 'cancelAnimationFrame', 'setTimeout', 'clearTimeout', 'getComputedStyle'];
  const previous = new Map(keys.map(key => [key, globalThis[key]]));
  const dom = shipworksDom();
  globalThis.document = dom.doc;
  globalThis.window = { innerWidth: 1920, innerHeight: 1080, addEventListener() {}, removeEventListener() {},
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }) };
  globalThis.getComputedStyle = () => ({ position: 'static' });
  globalThis.requestAnimationFrame = () => 1; globalThis.cancelAnimationFrame = () => {};
  globalThis.setTimeout = () => 1; globalThis.clearTimeout = () => {};
  const state = createGameState(4242);
  state.ui.docked = true; state.ui.dockedStationId = 'station_helios';
  const hull = SHIPS.find(s => s.id === 'ship_kestrel');
  const slots = buildSlotList(hull);
  const slot = slots.findIndex(row => row.type === 'utility');
  assert.ok(slot >= 0, 'kestrel has a utility slot for the scanner');
  const fittings = Array(slots.length).fill(null);
  const fittedInstances = {};
  if (fittedItem) { fittings[slot] = SCANNER_DEF; fittedInstances[slot] = fittedItem; }
  state.player.ownedShips = [{ defId: hull.id, fittings, fittedInstances }];
  state.player.activeShipIndex = 0;
  state.player.moduleInventory = inventory;
  const pilot = createAdventurePilot();
  pilot.fitted = {};
  state.player.pilot = pilot;
  // The registry record inspectComponentProvenance traces the unit back to:
  // Mara Venn's hull, title still disputed.
  ensureShipjack(state).vesselsById[SOURCE_VESSEL] = {
    vesselId: SOURCE_VESSEL, defId: 'ship_wasp', name: 'Wasp', title: 'disputed',
    recognizedOwner: 'captain_mara_venn', originalOwner: 'captain_mara_venn',
    custodian: 'player', location: { kind: 'berth', stationId: 'station_helios' },
  };
  state.render = { renderer: { getContext: () => ({ isContextLost: () => true }) } };
  const stage = createShipStage({ state, bus: createBus(), screenMemory: {
    read: (_screen, key, fallback) => ({ mode: 'fleet' })[key] ?? fallback, set() {},
  } });
  stage.onShow();
  return {
    ...dom, stage, state, slot,
    async openChooser() {
      const slotfield = dom.regions.get('.sx-sw__slotfield');
      const chooser = dom.regions.get('.sx-sw__chooser');
      const anchor = { getAttribute: key => key === 'data-spatial-slot' ? String(slot) : null,
        closest: sel => sel === '[data-spatial-slot]' ? anchor : null };
      await slotfield.fire(anchor);
      return chooser.innerHTML;
    },
    dispose() {
      stage.dispose();
      for (const [key, value] of previous) { if (value === undefined) delete globalThis[key]; else globalThis[key] = value; }
    },
  };
}

test('SHIFT-42: a tracked salvaged unit in the hold prints its last legitimate owner in the chooser', async () => {
  const mounted = mountShipworks({ inventory: [trackedItem()] });
  try {
    const html = await mounted.openChooser();
    assert.match(html, /In your hold/, 'the chooser lists the hold');
    assert.match(html, /last legitimate owner: Mara Venn/, 'the hold row names the last legitimate owner');
  } finally { mounted.dispose(); }
});

test('SHIFT-42: a tracked fitted unit prints its last legitimate owner on the equipped row', async () => {
  const mounted = mountShipworks({ fittedItem: trackedItem() });
  try {
    const html = await mounted.openChooser();
    assert.match(html, /Equipped/, 'the fitted unit wears the equipped row');
    assert.match(html, /last legitimate owner: Mara Venn/, 'the equipped row names the last legitimate owner');
  } finally { mounted.dispose(); }
});

test('SHIFT-42: an untracked unit stays anonymous — no owner line, no title invented', async () => {
  const mounted = mountShipworks({ inventory: [{ instanceId: 'mi_plain_1', defId: SCANNER_DEF }] });
  try {
    const html = await mounted.openChooser();
    assert.match(html, /In your hold/, 'the pristine unit still lists in the hold');
    assert.doesNotMatch(html, /last legitimate owner/, 'unknown provenance prints no owner');
  } finally { mounted.dispose(); }
});
