// SHIFT-03 + SHIFT-17 — salvage and discovery receipts draw their own glyphs.
//
// SHIFT-03: salvage receipts (src/systems/salvage.js) go out on toast kind 'salvage', mapped
// in toasts.js KIND_ICON to the three-shard 'salvage' glyph in the shared set — readable
// beside the credits hexagon (the cargo crate) at the 14 px receipt size.
// SHIFT-17: a discovery receipt ("Discovery: … saved to Codex", from discoveryPlate.js on
// channel 'discovery') is admitted by the Adventure glass and draws the existing exploration
// glyph (the dashed 'unknown' diamond), so it differs from a bounty (credits) receipt.
//
// Both are driven through the live producers (the salvage system and the discovery plate)
// into the real toast lane, with the DOM harness shape copied from
// test/ui-declutter-toast-coalesce.test.mjs.
import assert from 'node:assert/strict';
import test from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { hash32, mulberry32 } from '../src/core/rng.js';
import { glyphSvg, hasGlyph } from '../src/ui/glyphs.js';
import { createToasts } from '../src/ui/toasts.js';
import { createDiscoveryPlate } from '../src/ui/discoveryPlate.js';
import { salvage } from '../src/systems/salvage.js';
import { attentionAdmits } from '../src/ui/attentionGlass.js';
import { admitReceipt } from '../src/ui/hudAttention.js';

function installDom() {
  const byId = new Map();
  class FakeClassList {
    constructor(owner) { this.owner = owner; this.values = new Set(); }
    add(...vs) { vs.forEach((v) => this.values.add(v)); this._sync(); }
    remove(...vs) { vs.forEach((v) => this.values.delete(v)); this._sync(); }
    contains(v) { return this.values.has(v); }
    _sync() { this.owner._className = Array.from(this.values).join(' '); }
  }
  class FakeElement {
    constructor(tagName = 'div') {
      this.tagName = String(tagName).toUpperCase();
      this.children = [];
      this.parentNode = null;
      this.classList = new FakeClassList(this);
      this.attributes = new Map();
      this.listeners = new Map();
      this.style = {};
      this.textContent = '';
      this.id = '';
      this.isConnected = true;
      this._className = '';
      this.innerHTML = '';
    }
    get className() { return this._className; }
    set className(v) {
      this._className = String(v);
      this.classList.values = new Set(this._className.split(/\s+/).filter(Boolean));
    }
    setAttribute(k, v) { this.attributes.set(k, String(v)); }
    getAttribute(k) { return this.attributes.has(k) ? this.attributes.get(k) : null; }
    hasAttribute(k) { return this.attributes.has(k); }
    appendChild(child) {
      if (child.parentNode) child.parentNode.removeChild(child);
      child.parentNode = this;
      this.children.push(child);
      return child;
    }
    append(...nodes) { nodes.forEach((node) => this.appendChild(node)); }
    prepend(child) {
      if (child.parentNode) child.parentNode.removeChild(child);
      child.parentNode = this;
      this.children.unshift(child);
      return child;
    }
    removeChild(child) {
      this.children = this.children.filter((c) => c !== child);
      child.parentNode = null;
      return child;
    }
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, []);
      this.listeners.get(type).push(fn);
    }
    contains(node) {
      for (let n = node; n; n = n.parentNode) if (n === this) return true;
      return false;
    }
    querySelector() { return null; }
  }
  const toasts = new FakeElement('div'); toasts.id = 'toasts';
  const live = new FakeElement('div'); live.id = 'toast-live';
  const hud = new FakeElement('div'); hud.id = 'hud';
  byId.set('toasts', toasts); byId.set('toast-live', live); byId.set('hud', hud);
  const previous = { document: globalThis.document, raf: globalThis.requestAnimationFrame };
  globalThis.document = {
    getElementById: (id) => byId.get(id) || null,
    createElement: (tag) => new FakeElement(tag),
    body: { dataset: {} },
    documentElement: { dataset: {}, style: { setProperty() {} } },
    activeElement: null,
  };
  globalThis.requestAnimationFrame = (fn) => { fn(); return 1; };
  const cardIcon = (el) => {
    const icon = el && el.children.find((c) => String(c.className).includes('sf-toast__icon'));
    return icon ? icon.innerHTML : null;
  };
  const cardText = (el) => {
    const body = el && el.children.find((c) => String(c.className).includes('sf-toast__text'));
    return body ? body.textContent : '';
  };
  return {
    cards: () => toasts.children.filter((el) => String(el.className).includes('sf-toast')
      && !el.classList.contains('sf-toast--out')),
    cardIcon, cardText,
    restore() {
      if (previous.document === undefined) delete globalThis.document; else globalThis.document = previous.document;
      if (previous.raf === undefined) delete globalThis.requestAnimationFrame;
      else globalThis.requestAnimationFrame = previous.raf;
    },
  };
}

function flightState() {
  const ship = { id: 1, vel: { x: 0, z: 0 } };
  return {
    mode: 'flight', run: null, ui: {}, input: {}, playerId: 1,
    player: { tether: { active: false }, hints: {} },
    entities: new Map([[1, ship]]), entityList: [ship],
    world: {
      currentSectorId: 'sector_belt',
      sectors: { belt: { name: 'Belt', pois: [{ id: 'vault', name: 'The Vault', type: 'site' }] } },
    },
    meta: { seed: 47 }, seed: 47, tick: 0, simTime: 100,
    salvage: { points: [], plannedSectorId: null, sources: {} },
    missions: { boards: {}, active: [], completedLog: [], receipts: [], nextId: 1 },
    story: { beatIndex: 0, branch: null, flags: {}, chainProgress: 0 },
    factions: {}, nav: {}, settings: { gameplay: { tutorialHints: false } },
  };
}

test('SHIFT-03: the salvage glyph is three shards and differs from the cargo-crate credits glyph', () => {
  assert.equal(hasGlyph('salvage'), true, 'salvage is in the shared glyph set');
  const salvagePaths = [...glyphSvg('salvage', 14).matchAll(/<path [^>]*?d="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(salvagePaths.length, 3, 'three shard strokes');
  for (const d of salvagePaths) assert.match(d, /Z$/, 'each shard is a closed outline');
  assert.notEqual(glyphSvg('salvage', 14), glyphSvg('credits', 14), 'reads apart from the cargo crate');
  assert.notEqual(glyphSvg('salvage', 14), glyphSvg('info', 14), 'not the generic info fallback');
  assert.notEqual(glyphSvg('salvage', 14), glyphSvg('unknown', 14), 'not the missing-glyph fallback');
});

test('SHIFT-03: a real salvage-system receipt draws the three-shard glyph in the toast lane', () => {
  const dom = installDom();
  const state = flightState();
  const bus = createBus();
  const ui = createToasts({ bus, state });
  const salvageSys = { ...salvage };
  salvageSys.init({ state, bus, helpers: { hash32, mulberry32 }, registry: { get: () => null } });
  const rawToasts = [];
  bus.on('toast', (p) => rawToasts.push(p));
  try {
    // The live producer: the salvage system's field-vulture claim receipt.
    bus.emit('salvage:fieldVulture', {
      encounterId: 'e1_h6', sectorId: 'sector_belt', loot: 'highest', risk: 'high',
      winner: 'reach', resolution: 'fled',
    });
    const receipt = rawToasts.find((p) => /vulture/i.test(p.text || ''));
    assert.ok(receipt, 'the salvage system emitted its receipt');
    assert.equal(receipt.kind, 'salvage', 'the producer sends kind salvage, not info');

    assert.equal(dom.cards().length, 1, 'the receipt drew a card in Adventure flight');
    const card = dom.cards()[0];
    assert.match(String(card.className), /sf-toast--salvage/, 'the card carries the salvage kind');
    assert.equal(dom.cardIcon(card), glyphSvg('salvage', 14), 'the card draws the three-shard glyph');

    // Admission is unchanged from the old info kind: a system receipt in flight.
    assert.equal(admitReceipt({ text: receipt.text, kind: receipt.kind, state }).admit, true);
    assert.equal(attentionAdmits(state, { source: 'system', kind: 'salvage', text: receipt.text }), true);
  } finally {
    salvageSys.destroy?.();
    ui.destroy();
    dom.restore();
  }
});

test('SHIFT-17: a real discovery receipt is admitted in Adventure flight and draws the exploration glyph', () => {
  const dom = installDom();
  const state = flightState();
  const bus = createBus();
  const ui = createToasts({ bus, state });
  const plate = createDiscoveryPlate({ bus, state });
  try {
    // The live producer: the first-discovery plate on a quiet flight.
    bus.emit('discovery:plateUnlocked', { sectorId: 'belt', poiId: 'vault' });
    plate.tick();
    assert.equal(dom.cards().length, 1, 'the discovery receipt drew a card in Adventure flight');
    const card = dom.cards()[0];
    assert.match(dom.cardText(card), /^Discovery: The Vault · saved to Codex$/);
    assert.equal(dom.cardIcon(card), glyphSvg('unknown', 14),
      'the card draws the dashed-diamond exploration glyph, not the info ring');

    // The glass admits the discovery source (and the plate's info+discovery shape).
    assert.equal(attentionAdmits(state, { source: 'discovery', kind: 'discovery', text: 'Discovery: X' }), true);
    assert.equal(admitReceipt({
      text: 'Discovery: The Vault · saved to Codex', kind: 'info', channel: 'discovery', state,
    }).admit, true);
  } finally {
    plate.destroy();
    ui.destroy();
    dom.restore();
  }
});

test('SHIFT-17: a bounty receipt still draws the credits glyph and combat admission is unchanged', () => {
  const dom = installDom();
  const state = flightState();
  const bus = createBus();
  const ui = createToasts({ bus, state });
  try {
    bus.emit('toast', { text: 'Bounty paid · +500 CR', kind: 'credits', ttl: 4 });
    assert.equal(dom.cards().length, 1, 'the bounty receipt drew a card');
    const card = dom.cards()[0];
    assert.equal(dom.cardIcon(card), glyphSvg('credits', 14), 'bounty keeps the cargo-crate credits glyph');
    assert.notEqual(dom.cardIcon(card), glyphSvg('unknown', 14), 'a discovery differs from a bounty');

    // Combat admission unchanged; prose sources other than discovery stay off the glass.
    assert.equal(admitReceipt({ text: 'Target destroyed', kind: 'info', channel: 'combat', state }).admit, true);
    assert.equal(attentionAdmits(state, { source: 'combat', text: 'Taking fire' }), true);
    assert.equal(attentionAdmits(state, { source: 'bark', text: 'The desk is open.' }), false);
    assert.equal(attentionAdmits(state, { source: 'news', text: 'Ore is up.' }), false);
    assert.equal(attentionAdmits(state, { kind: 'error', text: 'Docking denied' }), true);
  } finally {
    ui.destroy();
    dom.restore();
  }
});
