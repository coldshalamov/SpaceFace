// Drives the shipped HUD attention contracts on the live modules.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext as runOwnerInNewContext } from 'node:vm';
import { fileURLToPath } from 'node:url';
import { parse } from '@babel/parser';
import { HUD_ELEMENT_QUERY_STAND_INS } from './helpers/hudElementQueryStandIns.mjs';

import {
  admitReceipt,
  contactRosterExpanded,
  firstUseAttachKind,
  firstUseLine,
  formatDestinationLine,
  formatRosterCount,
  hudJobFromState,
  markFirstUseHint,
  masslineInstrumentLoad,
  masslineInstrumentReadout,
  masslineInstrumentVisible,
  OPENING_INSTRUCTION_WINDOW_S,
  openingInstructionSolo,
  openingObjectivePending,
  RECEIPT_MAX,
  resolveFirstUseEntityId,
  shouldShowFirstUseHint,
  shipGlyphBox,
  SHIP_GLYPH_BOX,
  syncTutorialFlightCard,
  tutorialFlightCardLayout,
  vitalNumericVisible,
} from '../src/ui/hudAttention.js';
import { flightDestinationSurface, presentedEntityAnchorPos, resolveFlightObjectiveCommand, resolveObjectiveHudLayout } from '../src/ui/hud.js';
import { createToasts } from '../src/ui/toasts.js';
import { createSectorLawPresenter } from '../src/ui/sectorLawPresenter.js';
import { DANGER_PRIORITY, VoiceQueue } from '../src/ui/voiceArbiter.js';
import { createBus } from '../src/core/eventBus.js';
import { SWARM_RULESET } from '../src/data/swarmMode.js';

const HUD_SRC = readFileSync(new URL('../src/ui/hud.js', import.meta.url), 'utf8');
const TOASTS_SRC = readFileSync(new URL('../src/ui/toasts.js', import.meta.url), 'utf8');
const UIROOT_SRC = readFileSync(new URL('../src/ui/uiRoot.js', import.meta.url), 'utf8');
const ONBOARDING_SRC = readFileSync(new URL('../src/systems/onboarding.js', import.meta.url), 'utf8');
const CSS_SRC = readFileSync(new URL('../styles/ui.css', import.meta.url), 'utf8');
const COMMS_SRC = readFileSync(new URL('../src/ui/comms.js', import.meta.url), 'utf8');
const LAW_SRC = readFileSync(new URL('../src/ui/sectorLawPresenter.js', import.meta.url), 'utf8');
const ARBITER_SRC = readFileSync(new URL('../src/ui/voiceArbiter.js', import.meta.url), 'utf8');

// Isolated nested-owner checks share the real receipt geometry helpers, just as createHud's
// closure does. No cross-call cache is active here; the dedicated receipt test drives flushes.
const receiptHelperNames = new Set(['queryReceiptGeometry', 'readReceiptRect', 'setReceiptStyle',
  'staleKeptQueries']);
const receiptHelperOwners = [];
function collectReceiptHelpers(node) {
  if (!node || typeof node !== 'object') return;
  if (node.type === 'FunctionDeclaration' && receiptHelperNames.has(node.id?.name)) {
    receiptHelperOwners.push(HUD_SRC.slice(node.start, node.end));
    return;
  }
  for (const value of Object.values(node)) {
    if (Array.isArray(value)) value.forEach(collectReceiptHelpers);
    else if (value && typeof value === 'object') collectReceiptHelpers(value);
  }
}
collectReceiptHelpers(parse(HUD_SRC, { sourceType: 'module' }));
assert.equal(receiptHelperOwners.length, receiptHelperNames.size);
// The flight HUD reads geometry through its geometry owner (hudGeometry.js). With no ResizeObserver in
// Node the owner measures on demand, so these harnesses keep driving the placers with fake rectangles.
import { createHudGeometry } from '../src/ui/hudGeometry.js';
function runInNewContext(code, context) {
  if (!context.geometry) context.geometry = createHudGeometry({ windowRef: null });
  if (context.lastRightDockLeft === undefined) context.lastRightDockLeft = '';
  // The production invalidation owner touches the live left column and right dock; extracted
  // harnesses without those plates keep the same "nothing to touch" read.
  if (context.leftContext === undefined) context.leftContext = null;
  if (context.rightDock === undefined) context.rightDock = null;
  if (!context.setStyle) {
    // The extracted receipt helpers write styles through the flight HUD's binder
    // (src/ui/kit/bind.js, uiflight.hud-binder): this stand-in mirrors its write-skip so the
    // helpers run exactly as they do in the game. Fixtures that provide their own keep theirs.
    context.setStyle = (el, prop, value) => {
      if (!el) return;
      const cache = el._sfStyle || (el._sfStyle = {});
      if (cache[prop] === value) return;
      cache[prop] = value;
      el.style[prop] = value;
    };
  }
  return runOwnerInNewContext(`${HUD_ELEMENT_QUERY_STAND_INS}
    var receiptGeometryRects = null;
    var keptQueryScopes = new Map();
    ${receiptHelperOwners.join('\n')};\n${code}`, context);
}

function installToastDom() {
  const byId = new Map();
  class FakeClassList {
    constructor(owner) { this.owner = owner; this.values = new Set(); }
    add(...vs) { vs.forEach((v) => this.values.add(v)); this._sync(); }
    remove(...vs) { vs.forEach((v) => this.values.delete(v)); this._sync(); }
    contains(v) { return this.values.has(v); }
    // Mirror the real DOM: className and classList are two views of one attribute. Without the
    // sync a className-based filter can never see state classes added after creation.
    _sync() { this.owner.className = Array.from(this.values).join(' '); }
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
    }
    setAttribute(k, v) { this.attributes.set(k, String(v)); }
    getAttribute(k) { return this.attributes.has(k) ? this.attributes.get(k) : null; }
    appendChild(child) {
      if (child.parentNode) child.parentNode.removeChild(child);
      child.parentNode = this;
      this.children.push(child);
      return child;
    }
    append(...nodes) { nodes.forEach((node) => this.appendChild(node)); }
    prepend(child) { return this.appendChild(child); }
    removeChild(child) {
      this.children = this.children.filter((c) => c !== child);
      child.parentNode = null;
      return child;
    }
    remove() {
      if (this.parentNode) this.parentNode.removeChild(this);
    }
    addEventListener() {}
    querySelector() { return null; }
  }
  const toasts = new FakeElement('div');
  toasts.id = 'toasts';
  const live = new FakeElement('div');
  live.id = 'toast-live';
  const hud = new FakeElement('div');
  hud.id = 'hud';
  byId.set('toasts', toasts);
  byId.set('toast-live', live);
  byId.set('hud', hud);
  const previous = globalThis.document;
  globalThis.document = {
    getElementById: (id) => byId.get(id) || null,
    createElement: (tag) => new FakeElement(tag),
    body: { dataset: {} },
    activeElement: null,
  };
  globalThis.requestAnimationFrame = (fn) => { fn(); return 1; };
  return {
    toasts,
    hud,
    restore() {
      globalThis.document = previous;
    },
  };
}

// Minimal DOM for the sector-law presenter: element.querySelector resolves data-k stubs so the
// real showSector/renderIncident paths can paint without a browser.
function installSectorLawDom() {
  class FakeClassList {
    constructor() { this.values = new Set(); }
    add(...vs) { vs.forEach((v) => this.values.add(v)); }
    remove(...vs) { vs.forEach((v) => this.values.delete(v)); }
    contains(v) { return this.values.has(v); }
  }
  class FakeElement {
    constructor(tagName = 'div') {
      this.tagName = String(tagName).toUpperCase();
      this.children = [];
      this.parentNode = null;
      this.classList = new FakeClassList();
      this.attributes = new Map();
      this.style = {};
      this.dataset = {};
      this.textContent = '';
      this.id = '';
      this.className = '';
      this.hidden = false;
    }
    setAttribute(k, v) { this.attributes.set(k, String(v)); }
    getAttribute(k) { return this.attributes.has(k) ? this.attributes.get(k) : null; }
    removeAttribute(k) { this.attributes.delete(k); }
    appendChild(child) {
      if (child.parentNode) child.parentNode.removeChild(child);
      child.parentNode = this;
      this.children.push(child);
      return child;
    }
    prepend(child) { return this.appendChild(child); }
    removeChild(child) {
      this.children = this.children.filter((c) => c !== child);
      child.parentNode = null;
      return child;
    }
    remove() {
      if (this.parentNode) this.parentNode.removeChild(this);
    }
    addEventListener() {}
    querySelector() { return new FakeElement('span'); }
  }
  const byId = new Map();
  const uiRoot = new FakeElement('div');
  uiRoot.id = 'ui-root';
  byId.set('ui-root', uiRoot);
  const head = new FakeElement('head');
  const previous = globalThis.document;
  globalThis.document = {
    getElementById: (id) => byId.get(id) || null,
    createElement: (tag) => new FakeElement(tag),
    querySelector: () => null,
    documentElement: { dataset: {} },
    head,
    body: { dataset: {} },
    activeElement: null,
  };
  return {
    uiRoot,
    restore() {
      globalThis.document = previous;
    },
  };
}

test('ship numbers appear only when hull or shields are actually low', () => {
  assert.equal(vitalNumericVisible(1), false);
  assert.equal(vitalNumericVisible(0.5), false);
  assert.equal(vitalNumericVisible(0.49), true);
  assert.equal(vitalNumericVisible(0), true);
  assert.equal(vitalNumericVisible(NaN), false);
});

test('one destination line already carries distance and ETA', () => {
  assert.equal(
    formatDestinationLine({
      action: 'Follow the marked route',
      distanceText: '420 WU',
      etaText: 'ETA 12s',
      bearing: '↗',
    }),
    'Follow the marked route · 420 WU · ETA 12s · ↗',
  );
  // HUD-FRAME-BREADTH: the 10Hz numeric block is three scheduler jobs; the tracker paint lives
  // in runMissionTrackerTick now, still the only owner of this surface.
  const paint = HUD_SRC.slice(
    HUD_SRC.indexOf('function runMissionTrackerTick'),
    HUD_SRC.indexOf('function runContextRowTick'),
  );
  assert.match(paint, /flightDestinationSurface\(state, command, temporaryCircuit, \{ guidance \}\)/);
  assert.match(paint, /setTextSwap\(mtTitle,\s*actLine\)/);
  assert.match(paint, /setDisplay\(mtTitle,\s*!!actLine\)/);
  // mtTime's display is owned by paintTutorialTrackerCaption; no redundant pre-hide.
  assert.match(paint, /paintTutorialTrackerCaption\(mtTime, temporaryCircuit \? null : state, words\.line\)/);
  assert.doesNotMatch(paint, /setDisplay\(mtTime,\s*false\)/);
  assert.doesNotMatch(paint, /mtMarkerLine\(/);
  assert.doesNotMatch(paint, /coreText\('currentObjective'\)/);
  assert.doesNotMatch(paint, /coreText\('tutorialObjective'\)/);
  assert.doesNotMatch(HUD_SRC, /elNavReadout|sf-nav-readout/);
  const state = {
    simTime: 10,
    entities: new Map([[1, { pos: { x: 0, z: 0 }, vel: { x: 20, z: 0 } }]]),
    playerId: 1,
    nav: { waypoint: { reason: 'Follow the marked route', pos: { x: 400, z: 0 }, label: 'Helios' } },
    missions: { active: [] },
    ui: {},
  };
  const command = resolveFlightObjectiveCommand(state, state.nav.waypoint);
  const dest = flightDestinationSurface(state, command);
  assert.equal(dest.show, true);
  assert.match(dest.line, /Follow the marked route/);
  assert.match(dest.line, /WU|ETA/);
  assert.doesNotMatch(dest.line, /CURRENT OBJECTIVE|TUTORIAL OBJECTIVE|AMBER DIAMOND|GOAL ·/);
});

test('the phone recovery copy fits even when the mission waypoint owns navigation alone', () => {
  const state = { mode: 'flight', ui: {}, missions: { active: [] }, nav: {
    waypoint: { kind: 'mission', missionId: 'sample', label: '47-A sample',
      reason: 'Bring the 47-A sample to Helios Station', pos: { x: 20, z: 0 } },
  } };
  const command = resolveFlightObjectiveCommand(state);
  assert.equal(command.owner, 'navigation');
  const dest = flightDestinationSurface(state, command);
  assert.equal(dest.compactAction, 'Bring back the 47-A sample');
  assert.match(dest.line, /Bring the 47-A sample to Helios Station/);
});

test('the recovered 47-A sample keeps the one job title on the command strip', () => {
  const mission = {
    id: 'm_1', status: 'active', storyTag: 'campaign47a:b0:recovery',
    type: 'salvage_retrieval', params: { contractId: '47-A', sampleRecovered: true },
  };
  const state = {
    mode: 'flight',
    ui: { trackedMissionId: 'm_1' },
    missions: { active: [mission] },
    nav: { waypoint: { kind: 'mission', missionId: 'm_1', label: '47-A sample',
      reason: 'Bring the 47-A sample to Helios Station', pos: { x: 20, z: 0 } } },
  };
  const command = resolveFlightObjectiveCommand(state);
  assert.equal(command.owner, 'tracked-mission');
  const dest = flightDestinationSurface(state, command);
  assert.equal(dest.compactAction, 'Bring back the 47-A sample',
    'the sample aboard still reads the job title, never "Deliver 47-A to Helios Station"');
});

test('campaign story objective stays off the mission tracker during a live Crucible run', () => {
  const state = { run: { kind: 'survival', ruleset: 'swarm', phase: 'active' } };
  const storyCommand = { owner: 'story' };
  assert.deepEqual(
    flightDestinationSurface(state, storyCommand),
    { show: false, line: '', urgent: false, actLine: '' },
    'a live survival run owns its HUD and cannot inherit the campaign story prompt',
  );

  state.run = { kind: 'adventure', phase: 'active' };
  const campaign = flightDestinationSurface(state, storyCommand);
  assert.equal(campaign.show, true, 'campaign flight keeps the story objective prompt');
  assert.match(campaign.line, /Mission Log/);
});

test('receipt taxonomy rejects Target and danger, admits pay and errors (c5691d82eda moved the cargo voice)', () => {
  assert.equal(admitReceipt({ text: 'Target: Raider', kind: 'info' }).admit, false);
  assert.equal(admitReceipt({ text: 'Shield down — protect the hull', kind: 'danger' }).admit, false);
  // c5691d82eda replaced the all-caps CARGO FULL mirror with the plain cargo voice line the
  // alert floor now speaks ('Hold full. Dock to sell.'); that is the line toasts.js must drop.
  assert.equal(admitReceipt({ text: 'Hold full. Dock to sell.', kind: 'warn' }).admit, false);
  assert.equal(admitReceipt({ text: 'W thrusts. A D steer.', kind: 'info' }).admit, false);
  assert.equal(admitReceipt({ text: 'Sold 12 Iron Ore · +840 cr', kind: 'good' }).admit, true);
  assert.equal(admitReceipt({ text: 'Insufficient credits', kind: 'error' }).admit, true);
  assert.equal(admitReceipt({
    text: 'Platinum x1',
    kind: 'good',
    combat: true,
  }).admit, false);
  assert.equal(admitReceipt({
    text: 'Saved slot 1',
    kind: 'info',
    combat: true,
  }).admit, true);
  assert.equal(RECEIPT_MAX, 2);
});

test('createToasts uses admitReceipt and keeps at most two receipts', () => {
  const dom = installToastDom();
  try {
    const bus = createBus();
    createToasts({ bus });
    bus.emit('toast', { text: 'Target: Raider', kind: 'info', ttl: 2 });
    bus.emit('toast', { text: 'Shield down — protect the hull', kind: 'danger', ttl: 2 });
    bus.emit('toast', { text: 'Sold 12 Iron Ore · +840 cr', kind: 'good', ttl: 3 });
    bus.emit('toast', { text: '+12 REP · DMC', kind: 'rep', ttl: 3 });
    bus.emit('toast', { text: 'Saved slot 1', kind: 'info', ttl: 3 });
    // A receipt in its exit beat stays mounted ~170 ms (d9619d568); the live count is the
    // admission contract, so cards already leaving don't count against RECEIPT_MAX.
    const cards = dom.toasts.children.filter((el) => el.className && String(el.className).includes('sf-toast')
      && !el.classList.contains('sf-toast--out'));
    assert.equal(cards.length, 2);
    assert.ok(cards.every((el) => !/Target:/.test(el.textContent)));
    assert.match(TOASTS_SRC, /admitReceipt/);
    assert.match(TOASTS_SRC, /RECEIPT_MAX/);
  } finally {
    dom.restore();
  }
});

test('fight attention quiets calm receipts even while the massline owns the HUD job', () => {
  const dom = installToastDom();
  try {
    const bus = createBus();
    const ui = createToasts({ bus });
    globalThis.document.body.dataset.sfHudJob = 'massline';
    bus.emit('toast', { text: 'MARKET ALERT: Impulse Charge SHORTAGE at Margin Fence', kind: 'warn', ttl: 5 });
    bus.emit('toast', { text: 'Autopilot disengaged', kind: 'info', ttl: 5 });
    const textOf = (el) => `${el.textContent || ''} ${(el.children || []).map(textOf).join(' ')}`;
    const active = () => dom.toasts.children.filter((el) => el.className && String(el.className).includes('sf-toast')
      && !el.classList.contains('sf-toast--out'));
    assert.equal(active().length, 2, 'both calm receipts begin live');

    globalThis.document.body.dataset.hudAttention = 'fight';
    ui.tick();
    assert.ok(active().every((el) => !/MARKET ALERT/.test(textOf(el))),
      'a market wire receipt yields as soon as attention becomes fight');
    assert.ok(active().some((el) => /Autopilot disengaged/.test(textOf(el))),
      `the direct control-mode receipt survives the fight: ${active().map((el) => `${textOf(el)}|${el.className}`).join(' ; ')}`);

    bus.emit('toast', { text: 'Shift horn sounds — the lane fills.', kind: 'warn', ttl: 5 });
    assert.ok(active().every((el) => !/Shift horn/.test(textOf(el))),
      'attention, not the massline HUD job, decides new receipt admission');
    ui.destroy();
  } finally {
    dom.restore();
  }
});

test('first-flight instruction yields space to the right target dock on narrow viewports', () => {
  const wide = tutorialFlightCardLayout(resolveObjectiveHudLayout(1440, 900));
  assert.equal(wide.maxWidth, 672, 'the existing wide-screen card size is preserved');
  assert.equal(wide.centerX, 720, 'the wide-screen card remains centered');

  const narrowHud = resolveObjectiveHudLayout(900, 900);
  const narrow = tutorialFlightCardLayout(narrowHud);
  const rightDockLeft = narrowHud.rightDock.x;
  assert.ok(narrow.maxWidth < wide.maxWidth, 'the instruction condenses when the inspector consumes space');
  assert.ok(narrow.centerX + narrow.maxWidth / 2 <= rightDockLeft - 16,
    'the instruction remains clear of the target inspector');

  const phoneHud = resolveObjectiveHudLayout(320, 900);
  const phone = tutorialFlightCardLayout(phoneHud);
  // New rule (phone evidence 12-05): on compact panels the card seats right of the objective
  // chip column — centered 86vw put its left edge over the chip's TAP affordance.
  assert.ok(phone.centerX - phone.maxWidth / 2 >= 144, 'the card clears the objective chip column');
  assert.ok(phone.centerX + phone.maxWidth / 2 <= 312, 'the card stays inside the viewport margin');

  const phoneLandscapeHud = resolveObjectiveHudLayout(844, 390);
  const phoneLand = tutorialFlightCardLayout(phoneLandscapeHud);
  assert.ok(phoneLand.centerX - phoneLand.maxWidth / 2 >= 188,
    'the landscape phone card clears the objective chip column');
  assert.ok(phoneLand.maxWidth > 500, 'the landscape phone card keeps most of the width');
});

test('roster stays reachable and collapses to a count at rest', () => {
  assert.equal(contactRosterExpanded({ pinned: false, nearbyHostile: false }), false);
  assert.equal(contactRosterExpanded({ nearbyHostile: true }), true);
  assert.equal(contactRosterExpanded({ selected: true }), true);
  assert.equal(formatRosterCount([
    { hostile: true },
    { hostile: true },
    { hostile: false },
  ]), '2 HOSTILE · 3');
});

test('Massline instrument is analog while latched and absent when cut', () => {
  assert.equal(masslineInstrumentVisible(null), false);
  assert.equal(masslineInstrumentVisible({ active: false }), false);
  const tether = { active: true, load: 0.7, restLength: 48, phase: 'loaded' };
  const live = masslineInstrumentReadout(tether);
  assert.ok(live);
  assert.equal(live.releaseOpen, true);
  assert.equal(live.length, 48);
  assert.equal(masslineInstrumentLoad(tether), live.load);
  assert.equal(masslineInstrumentLoad({ active: true, strain: 1.2 }), 1);
  assert.match(HUD_SRC, /Math\.max\(masslineInstrumentLoad\(tether\), envelope\)/);
  assert.doesNotMatch(HUD_SRC, /paintTetherControlChips\(/);
});

test('first-use is teach-once and object-attached', () => {
  const hints = {};
  assert.equal(shouldShowFirstUseHint(hints, 'firstStation'), true);
  markFirstUseHint(hints, 'firstStation');
  assert.equal(shouldShowFirstUseHint(hints, 'firstStation'), false);
  assert.equal(firstUseAttachKind('firstStation'), 'station');
  assert.equal(firstUseAttachKind('firstDrill'), 'rock');
  assert.equal(firstUseAttachKind('masslineThrow'), 'latch');
  assert.equal(firstUseLine('masslineThrow'), 'Press F again to let go.');
  assert.ok(firstUseLine('masslineThrow').split(/\s+/).length < 8);
  assert.equal(firstUseLine('firstCombat'), 'Return fire.');
  assert.doesNotMatch(firstUseLine('firstCombat'), /LMB|Space\/F|auto-target/i);
  // The fifth power is Plow everywhere a player reads it; the old geometry word never reaches the glass.
  assert.equal(firstUseLine('firstConeOn'), 'Plow on. The lane ahead is yours.');
  assert.doesNotMatch(firstUseLine('firstConeOn'), /\bCone\b/);
  assert.equal(resolveFirstUseEntityId({ playerId: 1 }, {
    targetId: 1,
    attackerId: 42,
    amount: 12,
    applied: 12,
    isPlayer: true,
    brokeShield: true,
    shieldHit: true,
    hullHit: false,
  }), 42, 'live combat:damage must attach to the attacker, not the player target');
  assert.equal(resolveFirstUseEntityId({}, { attackerId: 77 }), 77);
  assert.equal(resolveFirstUseEntityId({}, { asteroidId: 12 }), 12);
  assert.equal(resolveFirstUseEntityId({
    entityList: [{ id: 9, data: { stationId: 'station_helios' } }],
  }, { stationId: 'station_helios' }), 9);
  assert.match(ONBOARDING_SRC, /hud:firstUse/);
  assert.match(ONBOARDING_SRC, /entityId/);
  assert.match(ONBOARDING_SRC, /resolveFirstUseEntityId/);
  assert.match(ONBOARDING_SRC, /entityId: p\.attackerId/);
  assert.doesNotMatch(ONBOARDING_SRC, /controlPrompt\('firstCombat'/);
  assert.doesNotMatch(ONBOARDING_SRC, /voice\.say\(\{ channel: 'tutorial', text, kind: 'info', ttl: 7/);
  assert.doesNotMatch(ONBOARDING_SRC, /_sfShowHints/);
  assert.doesNotMatch(ONBOARDING_SRC, /_updateControlBar/);
});

test('windshield key laundry is not mounted on the flight route', () => {
  assert.doesNotMatch(UIROOT_SRC, /hints\.id = 'control-hints'/);
  assert.doesNotMatch(UIROOT_SRC, /_sfShowHints/);
  assert.doesNotMatch(CSS_SRC, /#control-hints\s*\{/);
});

test('story HUD lies remain mounted', () => {
  assert.match(HUD_SRC, /createHudMeta/);
  const meta = readFileSync(fileURLToPath(new URL('../src/ui/hudMeta.js', import.meta.url)), 'utf8');
  assert.match(meta, /STABLE LOAD/);
});

test('anchored markers wait for the presented hull and track its drawn pose', () => {
  const out = { x: 0, y: 0, z: 0 };
  const entity = { id: 7, type: 'ship', alive: true, pos: { x: 500, y: 0, z: 300 } };

  // No renderer mesh registry (headless/test state): keep the sim anchor.
  const bare = { render: {}, world: { frameOrigin: { x: 0, z: 0 } } };
  assert.equal(presentedEntityAnchorPos(bare, entity, out), entity.pos,
    'without a meshes map the marker keeps its sim anchor');

  const mesh = { position: { x: 400, y: 0, z: 200 }, visible: false };
  const state = {
    render: { meshes: new Map([[7, mesh]]) },
    world: { frameOrigin: { x: 1000, z: 1000 } },
  };
  assert.equal(presentedEntityAnchorPos(state, entity, out), null,
    'a held-back root (runway / pending decode / publication gap) draws no marker over empty space');

  mesh.visible = true;
  mesh.position.y = 32;
  const anchored = presentedEntityAnchorPos(state, entity, out);
  assert.equal(anchored.y, 32, 'bars ride the displayed hull through a banked climb');
  assert.equal(anchored, out);
  assert.equal(anchored.x, 1400, 'frame-local 400 re-globalized by origin 1000');
  assert.equal(anchored.z, 1200);
  assert.notEqual(anchored.x, entity.pos.x,
    'the marker follows the drawn hull, not the latest sim tick');

  state.render.meshes.delete(7);
  assert.equal(presentedEntityAnchorPos(state, entity, out), null,
    'a hull type with no registered root has not been admitted yet');
  const noMeshEntity = { id: 9, _noMesh: true, pos: { x: 1, y: 0, z: 2 } };
  assert.equal(presentedEntityAnchorPos(state, noMeshEntity, out), noMeshEntity.pos,
    'entities that never own a hull keep their sim anchor');
  assert.equal(presentedEntityAnchorPos(state, null, out), null);
});

test('hud job follows latch, fight, and hurt', () => {
  const entities = new Map([
    [1, { hull: 10, hullMax: 100, team: 1 }],
    [2, { alive: true, team: 2 }],
  ]);
  const state = { playerId: 1, entities, player: { targetId: 2 } };
  assert.equal(hudJobFromState(state, { active: true }), 'hurt');
  entities.get(1).hull = 100;
  assert.equal(hudJobFromState(state, { active: true }), 'latch');
  assert.equal(hudJobFromState(state, null), 'fight');
  state.player.targetId = null;
  assert.equal(hudJobFromState(state, null), 'cruise');
});

test('the first two minutes keep exactly one instruction on screen', () => {
  // A fresh game with the staged rail running: the objective owns the whole window.
  const fresh = (simTime) => ({
    simTime,
    onboarding: { active: true, finished: false, startedAt: 0 },
    nav: { waypoint: null },
  });
  assert.equal(openingInstructionSolo(fresh(0)), true);
  assert.equal(openingInstructionSolo(fresh(OPENING_INSTRUCTION_WINDOW_S - 0.1)), true);
  // The window ends at exactly two minutes — secondary text surfaces return.
  assert.equal(openingInstructionSolo(fresh(OPENING_INSTRUCTION_WINDOW_S)), false);
  assert.equal(openingInstructionSolo(fresh(600)), false);
  // Player has done the thing and no objective stands: the others may speak again.
  assert.equal(openingInstructionSolo({
    simTime: 30,
    onboarding: { active: false, finished: true, startedAt: 0 },
    nav: { waypoint: null },
  }), false);
  // A standing objective reasserts the rule until it too is done.
  assert.equal(openingInstructionSolo({
    simTime: 30,
    onboarding: { active: false, finished: true, startedAt: 0 },
    nav: { waypoint: { reason: 'Follow the anomaly', label: 'ANOMALY' } },
  }), true);
  // A waypoint with no instruction text is a marker, not an instruction.
  assert.equal(openingObjectivePending({ nav: { waypoint: { pos: { x: 1, z: 1 } } } }), false);
  assert.equal(openingObjectivePending({ nav: { waypoint: { label: 'ANOMALY' } } }), true);
  // Defensive: no clock or no state never suppresses.
  assert.equal(openingInstructionSolo({}), false);
  assert.equal(openingInstructionSolo(null), false);
});

test('the opening objective defers the flight-controls card without spending its teach-once hint', () => {
  const dom = installToastDom();
  try {
    const state = {
      mode: 'flight',
      ui: {},
      simTime: 3.1,
      player: { hints: {} },
      onboarding: { active: true, finished: false, startedAt: 0, currentBeat: 0 },
      nav: { waypoint: { reason: 'Target the marked derelict.' } },
    };

    assert.equal(openingInstructionSolo(state), true);
    assert.equal(syncTutorialFlightCard(state), null, 'B0 keeps the HUD tracker as its only instruction');
    assert.equal(dom.hud.children.length, 0, 'the secondary flight-controls card is not mounted');
    assert.notEqual(state.player.hints.firstFlight, true, 'the hint remains available for the later quiet moment');

    state.simTime = OPENING_INSTRUCTION_WINDOW_S;
    const card = syncTutorialFlightCard(state);
    assert.ok(card, 'the controls card can appear when the existing opening gate expires');
    assert.match(card.textContent, /thrusts|flies/i);
    assert.equal(state.player.hints.firstFlight, true, 'the one-time hint is spent only when shown');
  } finally {
    dom.restore();
  }
});

test('the opening window anchors to the sim clock at game start, never wall time', () => {
  // A Continue mid-window keeps the remainder — the rule survives a save/load.
  const resumed = {
    simTime: 100,
    onboarding: { active: true, finished: false, startedAt: 50 },
    nav: { waypoint: null },
  };
  assert.equal(openingInstructionSolo(resumed), true);
  resumed.simTime = 200;
  assert.equal(openingInstructionSolo(resumed), false);
  // A loaded late save is not a new game — no fresh-opening suppression.
  assert.equal(openingInstructionSolo({
    simTime: 500,
    onboarding: { active: false, finished: true, startedAt: 0 },
    nav: { waypoint: { reason: 'Deliver ore' } },
  }), false);
  // A clock rewound behind its own anchor never opens the window.
  assert.equal(openingInstructionSolo({
    simTime: 10,
    onboarding: { active: false, finished: false, startedAt: 50 },
    nav: { waypoint: { reason: 'x' } },
  }), false);
});

test('mobile authority notices register and release their existing flight overlay', () => {
  const dom = installSectorLawDom();
  try {
    document.documentElement.dataset.sfMobile = '1';
    const calls = [];
    const hud = {
      registerExternalFlightCaption: (el) => calls.push(['register', el]),
      refreshExternalFlightCaption: (el) => calls.push(['refresh', el]),
      releaseExternalFlightCaption: (el) => calls.push(['release', el]),
    };
    const state = { mode: 'flight', ui: {}, simTime: 0, world: {}, playerId: 1 };
    const presenter = createSectorLawPresenter({ state, bus: createBus(), ui: { hud } });
    assert.equal(presenter.showDirectReceipt({ outcome: 'protected_withdrawal' }), true);
    assert.equal(presenter.el.parentNode, dom.uiRoot);
    assert.equal(presenter.el.dataset.flightCritical, 'true');
    assert.deepEqual(calls.map(([kind]) => kind), ['register']);
    assert.match(presenter.el.getAttribute('aria-label'), /CONTACT WITHDREW/);
    state.simTime = 5;
    presenter.tick();
    assert.equal(presenter.el.hidden, true, 'receipt retains its existing expiry');
    assert.deepEqual(calls.map(([kind]) => kind), ['register', 'release']);
    assert.equal(presenter.renderIncident({ id: 'inc', attackerId: 2, status: 'distress',
      cause: 'npc_piracy', factionId: 'faction_scn' }), true);
    assert.deepEqual(calls.map(([kind]) => kind), ['register', 'release', 'register']);
    presenter.hide();
    assert.equal(presenter.el.hidden, true);
    assert.deepEqual(calls.map(([kind]) => kind), ['register', 'release', 'register', 'release']);
    state.simTime = 30;
    assert.equal(presenter.showSector('sector_helios'), true);
    assert.equal(presenter.el.dataset.flightCritical, 'true', 'timed law line retains notice priority');
    state.simTime += 5;
    presenter.tick();
    assert.equal(presenter.el.dataset.lawMode, 'badge');
    assert.equal(presenter.el.dataset.flightCritical, undefined, 'steady badge does not evict other flight visuals');
    assert.deepEqual(calls.slice(-3).map(([kind]) => kind), ['register', 'release', 'register'],
      'the old critical registration is released before normal-priority registration');
    presenter.destroy();
  } finally { dom.restore(); }
});

test('the law paragraph retires during the opening while live incidents still surface', () => {
  const dom = installSectorLawDom();
  try {
    const state = {
      mode: 'flight',
      ui: {},
      simTime: 30,
      playerId: 'p1',
      entities: new Map(),
      world: { currentSectorId: 'sector_helios', sectors: {} },
      onboarding: { active: true, finished: false, startedAt: 0 },
      nav: { waypoint: null },
    };
    const presenter = createSectorLawPresenter({ state, bus: createBus() });
    assert.equal(presenter.showSector('sector_helios'), false,
      'the jurisdiction paragraph retires while the opening objective owns the screen');
    assert.equal(presenter.el.hidden, true);
    // The calm opening rail keeps unrelated NPC-on-NPC skirmishes off the screen; an incident
    // that actually involves the pilot always surfaces.
    assert.equal(presenter.renderIncident({
      id: 'inc-1', attackerId: 'npc-9', status: 'distress',
      cause: 'npc_piracy', factionId: 'faction_scn',
    }), false, 'an unrelated skirmish stays off the calm opening rail');
    assert.equal(presenter.el.hidden, true);
    assert.equal(presenter.renderIncident({
      id: 'inc-2', attackerId: 'p1', status: 'distress',
      cause: 'player_assault', factionId: 'faction_scn',
    }), true, 'an incident involving the pilot surfaces inside the window');
    assert.equal(presenter.el.hidden, false);
    presenter.hide();
    // After two minutes the entry card returns on the next sector handoff.
    state.simTime = 600;
    assert.equal(presenter.showSector('sector_helios'), true);
    assert.equal(presenter.el.hidden, false);
    presenter.destroy();
  } finally {
    dom.restore();
  }
});

test('the caption, comms lines and law card consult the opening rule', () => {
  // Caption: the HUD asks the rule before painting the event sentence; the aria-live line still
  // lands because assistive tech is not on screen.
  assert.match(HUD_SRC, /if \(openingInstructionSolo\(state\)[^}]*?\{\s*caption\.classList\.remove\('show'\)/,
    'the event caption must retire while the opening objective owns the screen');
  // Log line: authored scenario dialogue moved off the feed onto the speaker line queue
  // (c87d06eb718), which waits for a lull before it speaks. No feed bypass remains that could
  // stack a second instruction over the opening objective.
  assert.doesNotMatch(COMMS_SRC, /bypassAttentionGate/,
    'the authored-dialogue feed bypass retired with the speaker line queue');
  assert.match(COMMS_SRC, /listen\('scenario:dialogueLine', \(payload\) => queueLine\(/,
    'authored scenario dialogue rides the lull-gated speaker line, never the opening feed');
  assert.match(COMMS_SRC, /if \(openingInstructionSolo\(state\)\) \{\s*interruptLine\(now\);\s*return;/,
    'the speaker line queue waits out the opening one-instruction window');
  assert.match(COMMS_SRC, /attentionGateActive\(\)/,
    'ordinary chatter still queues behind the existing attention gate');
  // Law paragraph: the entry card consults the rule; incidents and receipts are untouched.
  assert.match(LAW_SRC, /function showSector[\s\S]*?if \(openingInstructionSolo\(state\)\) return false;/,
    'the sector-law entry card must retire while the opening objective owns the screen');
  assert.match(LAW_SRC, /subscribe\('law:distressRaised', renderIncident\)/,
    'live incidents keep their own surface');
});

test('the one-voice floor also keeps the objective solo during the opening', () => {
  const q = new VoiceQueue();
  q.enqueue({ channel: 'story', text: 'Traffic Control hails you.', ttl: 30 }, 0);
  q.enqueue({ channel: 'objective', text: 'Follow the anomaly', ttl: 30 }, 0);
  const solo = { openingSolo: true };
  // Inside the window the story line cannot hold the floor — the objective does.
  assert.equal(q.step(0, solo).channel, 'objective');
  // A higher-priority story line still cannot cut in — it stale-drops rather than surfacing late.
  assert.equal(q.step(1000, solo), null);
  assert.equal(q.active.channel, 'objective');
  // Danger is not an instruction — it always takes the floor.
  q.enqueue({ channel: 'alert', text: 'Shield down — protect the hull', priority: DANGER_PRIORITY, ttl: 5 }, 0);
  assert.equal(q.step(2000, solo).channel, 'alert');
  // Outside the window the same queue behaves exactly as before: story outranks objective.
  const open = new VoiceQueue();
  open.enqueue({ channel: 'story', text: 'Traffic Control hails you.', ttl: 30 }, 0);
  open.enqueue({ channel: 'objective', text: 'Follow the anomaly', ttl: 30 }, 0);
  assert.equal(open.step(0, {}).channel, 'story');
  // The system wrapper derives the policy from live state.
  assert.match(ARBITER_SRC, /openingSolo:\s*openingInstructionSolo\(this\.state\)/,
    'the arbiter must derive opening-solo policy from the sim clock');
});

test('swarm pad and pickup receipts still draw while attention is fight', () => {
  const dom = installToastDom();
  try {
    const bus = createBus();
    const state = { mode: 'flight', simTime: 500, playerId: 1, entities: new Map(), ui: {},
      run: { kind: 'survival', phase: 'active', ruleset: SWARM_RULESET } };
    const ui = createToasts({ bus, state });
    globalThis.document.body.dataset.sfHudJob = 'cruise';
    globalThis.document.body.dataset.hudAttention = 'fight';
    bus.emit('toast', { text: 'Railcannon fitted', kind: 'good', ttl: 3 });
    ui.tick();
    const textOf = (el) => `${el.textContent || ''} ${(el.children || []).map(textOf).join(' ')}`;
    const active = dom.toasts.children.filter((el) => el.className && String(el.className).includes('sf-toast')
      && !el.classList.contains('sf-toast--out'));
    assert.ok(active.some((el) => /Railcannon fitted/.test(textOf(el))), 'a Swarm pad buy still gets its receipt');
    ui.destroy();
  } finally { dom.restore(); }
});
