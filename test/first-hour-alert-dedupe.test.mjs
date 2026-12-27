// ONEVOICE-ALERT-DEDUPE-IMPL — first-hour / danger alert dedupe contract.
//
// Mechanical policy: tutorial/danger short status lines are spoken once via the
// one-voice floor (alerts.js → voiceArbiter → voice:surface). They must never
// also land as toast cards / #toast-live announcements.
//
// Pins:
//   1. Voice-origin (_fromVoice) toasts never render.
//   2. cargo-full / shield-down short semantics are arbiter-owned (no parallel toast).
//   3. Transaction ACK toasts still render (buy/sell/rep/credits).
//   4. Floor live-region does not re-speak identical re-surfaces.
//   5. Keyboard dismiss + polite toast channel a11y truth is preserved.
//
// Production surfaces only:
//   src/ui/alerts.js
//   src/ui/toasts.js
//
// Run:
//   node test/first-hour-alert-dedupe.test.mjs
// Adjacent (not modified by this lane):
//   node scripts/check-ui-a11y.mjs

import assert from 'node:assert/strict';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { presentationOrchestrator } from '../src/systems/presentationOrchestrator.js';
import { presentationAdapters } from '../src/systems/presentationAdapters.js';
import {
  createAlerts,
  isVoiceOwnedAlertToast,
  normalizeAlertToastText,
  VOICE_OWNED_ALERT_TEXTS,
} from '../src/ui/alerts.js';
import { createToasts } from '../src/ui/toasts.js';
import { voiceArbiter } from '../src/ui/voiceArbiter.js';

let passes = 0;
let failures = 0;

function check(name, fn) {
  try {
    fn();
    passes++;
    console.log(`  PASS  ${name}`);
  } catch (err) {
    failures++;
    console.log(`  FAIL  ${name}`);
    console.log(`        ${err && err.message ? err.message : err}`);
  }
}

// ── Minimal DOM for alerts + toasts ──────────────────────────────────────────

function installDom() {
  const byId = new Map();

  class FakeClassList {
    constructor() { this.values = new Set(); this._owner = null; }
    // DOM-faithful: classList mutations reflect in className (dismiss arms --out on the
    // fading card while it lingers one transition beat before removal).
    _sync() { if (this._owner) this._owner._className = [...this.values].join(' '); }
    add(...vs) { vs.forEach((v) => this.values.add(v)); this._sync(); }
    remove(...vs) { vs.forEach((v) => this.values.delete(v)); this._sync(); }
    contains(v) { return this.values.has(v); }
  }

  class FakeElement {
    constructor(tagName = 'div') {
      this.tagName = String(tagName).toUpperCase();
      this.children = [];
      this.childNodes = this.children;
      this.parentNode = null;
      this.ownerDocument = null;
      this.classList = new FakeClassList();
      this.classList._owner = this;
      this.attributes = new Map();
      this._listeners = new Map();
      this.style = {};
      this.dataset = {};
      this._className = '';
      this._textContent = '';
      this.hidden = false;
      this.disabled = false;
      this.isConnected = true;
      this.id = '';
    }
    get className() { return this._className; }
    set className(v) {
      this._className = String(v || '');
      this.classList.values = new Set(this._className.split(/\s+/).filter(Boolean));
    }
    get textContent() {
      if (this.children.length) return this.children.map((c) => c.textContent).join('');
      return this._textContent;
    }
    set textContent(v) {
      this._textContent = String(v == null ? '' : v);
      this.children.length = 0;
    }
    appendChild(child) {
      child.parentNode = this;
      child.ownerDocument = this.ownerDocument || globalThis.document || null;
      child.isConnected = this.isConnected;
      this.children.push(child);
      if (child.id) byId.set(child.id, child);
      return child;
    }
    prepend(child) {
      child.parentNode = this;
      child.ownerDocument = this.ownerDocument || globalThis.document || null;
      child.isConnected = this.isConnected;
      this.children.unshift(child);
      if (child.id) byId.set(child.id, child);
      return child;
    }
    append(...nodes) { nodes.forEach((n) => this.appendChild(n)); }
    removeChild(child) {
      const i = this.children.indexOf(child);
      if (i >= 0) this.children.splice(i, 1);
      child.parentNode = null;
      child.isConnected = false;
      return child;
    }
    addEventListener(type, fn) {
      if (!this._listeners.has(type)) this._listeners.set(type, []);
      this._listeners.get(type).push(fn);
    }
    setAttribute(name, value) { this.attributes.set(name, String(value)); }
    getAttribute(name) { return this.attributes.has(name) ? this.attributes.get(name) : null; }
    contains(candidate) {
      for (let n = candidate; n; n = n.parentNode) if (n === this) return true;
      return false;
    }
    focus() { document.activeElement = this; }
    blur() { if (document.activeElement === this) document.activeElement = document.body; }
  }

  const body = new FakeElement('body');
  const alerts = new FakeElement('div'); alerts.id = 'alerts'; byId.set('alerts', alerts); body.appendChild(alerts);
  const toasts = new FakeElement('div'); toasts.id = 'toasts'; byId.set('toasts', toasts); body.appendChild(toasts);
  const toastLive = new FakeElement('div'); toastLive.id = 'toast-live'; byId.set('toast-live', toastLive); body.appendChild(toastLive);

  globalThis.document = {
    body,
    documentElement: body,
    activeElement: body,
    getElementById(id) { return byId.get(id) || null; },
    createElement(tag) {
      const el = new FakeElement(tag);
      el.ownerDocument = globalThis.document;
      return el;
    },
    addEventListener() {},
    removeEventListener() {},
  };
  body.ownerDocument = document;
  globalThis.window = { addEventListener() {}, removeEventListener() {} };
  globalThis.requestAnimationFrame = (cb) => { cb(0); return 1; };
  globalThis.performance = { now: () => 1000 };

  return { alerts, toasts, toastLive, byId };
}

function toastCards(dom) {
  return dom.toasts.children.filter((c) => {
    const name = c.className && String(c.className);
    return name && name.includes('sf-toast') && !name.includes('sf-toast--out');
  });
}

function floorPills(dom) {
  return dom.alerts.children.filter((c) => c.className && String(c.className).includes('sf-alert--floor'));
}

function alertLiveRegion(dom, live) {
  return dom.alerts.children.find((c) => c.getAttribute && c.getAttribute('aria-live') === live);
}

// ── Source anchors ───────────────────────────────────────────────────────────

check('alerts exports voice-owned short-status policy (cargo/shield family)', () => {
  assert.ok(Array.isArray(VOICE_OWNED_ALERT_TEXTS) || VOICE_OWNED_ALERT_TEXTS.length >= 4);
  // Rule (words pass): one sentence-case cargo-full line, 'Hold full. Dock to sell.'
  assert.ok(VOICE_OWNED_ALERT_TEXTS.includes('Hold full. Dock to sell.'));
  assert.ok(VOICE_OWNED_ALERT_TEXTS.includes('Shield down — protect the hull'));
  assert.ok(VOICE_OWNED_ALERT_TEXTS.includes('Taking fire'));
  assert.ok(VOICE_OWNED_ALERT_TEXTS.includes('Out of fuel'));
  assert.equal(typeof isVoiceOwnedAlertToast, 'function');
  assert.equal(isVoiceOwnedAlertToast('Hold full. Dock to sell.'), true);
  assert.equal(isVoiceOwnedAlertToast('hold full. dock to sell.'), true);
  assert.equal(isVoiceOwnedAlertToast('shield down — protect the hull'), true);
  assert.equal(isVoiceOwnedAlertToast('Shield down — protect the hull'), true);
  // Long tutorial / ACK strings must NOT be owned (onboarding + market toasts pass through).
  assert.equal(
    isVoiceOwnedAlertToast('Cargo hold full! Dock at a station to audit or sell the sample and free up space.'),
    false,
  );
  assert.equal(isVoiceOwnedAlertToast('Sold 12 Iron Ore · +840 cr'), false);
  assert.equal(isVoiceOwnedAlertToast('+800 CR'), false);
  assert.equal(normalizeAlertToastText('Hold full. Dock to sell.!'), 'hold full. dock to sell');
});

// ── Runtime: voice mirror + parallel short status ────────────────────────────

check('a gate invite yields to charge, restores on abort and disappears on departure', () => {
  const dom = installDom(), bus = createBus();
  dom.alerts.querySelectorAll = () => []; // The scheduled seat pass runs after departure.
  createAlerts({ bus, state: { world: { sectors: { c: { name: 'Ceres' } } } } });
  const charge = () => bus.emit('jump:chargeStart', { via: 'gate', targetSectorId: 'c' });
  bus.emit('gate:range', { inRange: true, name: 'Gate to Ceres', gateTo: 'c' });
  assert.match(dom.alerts.textContent, /open the chart/);
  charge();
  assert.match(dom.alerts.textContent, /Gate charging · Ceres/);
  assert.doesNotMatch(dom.alerts.textContent, /open the chart/);
  bus.emit('jump:chargeAbort', {});
  assert.match(dom.alerts.textContent, /open the chart/);
  charge();
  bus.emit('jump:start', { via: 'gate', to: 'c' });
  assert.doesNotMatch(dom.alerts.textContent, /Ceres/);
});

check('runtime: _fromVoice and Hold full never create toast cards or toast-live text', () => {
  const dom = installDom();
  const bus = createBus();
  const toasts = createToasts({ bus });
  void toasts;

  bus.emit('toast', { text: 'Hold full. Dock to sell.', kind: 'warn', ttl: 2.5, _fromVoice: true });
  bus.emit('toast', { text: 'Hold full. Dock to sell.', kind: 'warn', ttl: 3.5 }); // floatingText parallel
  bus.emit('toast', { text: 'Shield down — protect the hull', kind: 'danger', ttl: 3, _fromVoice: true });
  bus.emit('toast', { text: 'Shield down — protect the hull', kind: 'danger', ttl: 3 });

  assert.equal(toastCards(dom).length, 0, 'owned short status must not render as toast cards');
  assert.equal(dom.toastLive.textContent, '', 'owned short status must not write #toast-live');
});

check('runtime: transaction ACK / mechanical toasts still render and announce once', () => {
  const dom = installDom();
  const bus = createBus();
  createToasts({ bus });

  bus.emit('toast', { text: 'Sold 12 Iron Ore · +840 cr', kind: 'good', ttl: 3 });
  bus.emit('toast', { text: '+12 REP · DMC', kind: 'good', ttl: 3.5 });
  bus.emit('toast', { text: 'Enemy Destroyed · +800 CR', kind: 'credits', ttl: 3.5 });

  const cards = toastCards(dom);
  assert.equal(cards.length, 2, 'receipts keep the newest two ACKs');
  assert.match(dom.toastLive.textContent, /Enemy Destroyed|REP|Sold/);
  for (const card of cards) {
    assert.equal(card.getAttribute('role'), 'button');
    assert.equal(card.getAttribute('tabindex'), '0');
    assert.equal(card.getAttribute('aria-live'), null, 'card is not itself a live region');
  }
});

check('a new flight drops the previous fight’s alert and receipt, including spoken text', () => {
  const dom = installDom();
  const bus = createBus();
  const state = { simTime: 0 };
  createAlerts({ bus });
  createToasts({ bus, state });
  voiceArbiter.init({ bus, state, helpers: {} });
  voiceArbiter.newGame();
  bus.emit('voice:say', { channel: 'info', kind: 'combat', id: 'combatOutcome:9', text: 'drone destroyed.', ttl: 6 });
  voiceArbiter.update(0, state);
  bus.emit('toast', { text: 'Sold 12 Iron Ore · +840 cr', kind: 'good', ttl: 3 });
  const floor = floorPills(dom)[0];
  assert.equal(floor.style.visibility, 'visible');
  assert.match(alertLiveRegion(dom, 'polite').textContent, /drone destroyed/);
  assert.equal(toastCards(dom).length, 1);
  bus.emit('game:new', {});
  assert.equal(floor.style.visibility, 'hidden');
  assert.equal(alertLiveRegion(dom, 'polite').textContent, '');
  assert.equal(toastCards(dom).length, 0);
  assert.equal(dom.toastLive.textContent, '');
  voiceArbiter.destroy();
});

check('runtime: cargo:full + parallel toast → one floor live region, zero toast cards', () => {
  const dom = installDom();
  const bus = createBus();
  const state = { simTime: 0 };
  const helpers = {};
  createAlerts({ bus });
  createToasts({ bus });
  voiceArbiter.init({ bus, state, helpers });
  voiceArbiter.newGame();

  // Legacy emitters may still send a parallel generic toast.
  bus.emit('cargo:full', {});
  bus.emit('toast', { text: 'Hold full. Dock to sell.', kind: 'warn', ttl: 3.5 });

  voiceArbiter.update(0, state);

  assert.equal(toastCards(dom).length, 0, 'no cargo toast card while arbiter owns the semantic');
  assert.equal(dom.toastLive.textContent, '', 'no cargo text in #toast-live');

  const floors = floorPills(dom);
  assert.equal(floors.length, 1, 'exactly one top-center floor pill');
  assert.match(floors[0].textContent, /Hold full. Dock to sell./);
  assert.equal(floors[0].getAttribute('role'), 'group');
  assert.equal(floors[0].getAttribute('aria-live'), 'off');
  assert.match(alertLiveRegion(dom, 'polite').textContent, /Hold full. Dock to sell./);
  assert.equal(alertLiveRegion(dom, 'assertive').textContent, '');
});

check('full scoops name the freight once until it fits or retries go quiet', () => {
  const dom = installDom();
  const bus = createBus();
  const cargo = { slotCount: 1, slots: [{ commodityId: 'cmdty_ore_iron', qty: 20 }] };
  const state = { simTime: 0, player: { cargo } };
  const lines = [];
  createAlerts({ bus, state });
  createToasts({ bus });
  bus.on('voice:say', line => { if (line.id === 'alert:cargo-full') lines.push(line.text); });
  voiceArbiter.init({ bus, state, helpers: {} });
  voiceArbiter.newGame();
  const reject = commodityId => bus.emit('cargo:full', { commodityId });
  try {
    reject('cmdty_ore_iron');
    voiceArbiter.update(0, state);
    assert.match(alertLiveRegion(dom, 'polite').textContent, /No room for Iron Ore\. Dock to sell\./);
    assert.equal(toastCards(dom).length, 0);
    for (let i = 1; i <= 6; i++) {
      state.simTime = 0.75 * i;
      reject('cmdty_ore_iron');
      reject('cmdty_live_specimen');
    }
    assert.deepEqual(lines, ['No room for Iron Ore. Dock to sell.', 'No room for Live Specimen (Cradled). Dock to sell.']);
    cargo.slots[0].qty--;
    bus.emit('cargo:changed', { cargo });
    cargo.slots[0].qty++;
    reject('cmdty_live_specimen');
    reject('cmdty_ore_iron');
    assert.deepEqual(lines.slice(2), [lines[0]], 'only the iron stack gained room');
    state.simTime += 3;
    reject('cmdty_live_specimen');
    voiceArbiter.update(0, state);
    assert.equal(lines[3], lines[1]);
    assert.match(alertLiveRegion(dom, 'polite').textContent, /Live Specimen/);
    reject('cmdty_munitions');
    assert.equal(lines.length, 4);
  } finally {
    voiceArbiter.destroy();
  }
});

check('runtime: only player recovery retires the active and queued shield warnings', () => {
  const dom = installDom();
  const bus = createBus();
  const state = createGameState(4242);
  state.playerId = 7;
  const helpers = {};
  createAlerts({ bus, state });
  createToasts({ bus });
  voiceArbiter.init({ bus, state, helpers });
  voiceArbiter.newGame();

  presentationOrchestrator.init({ state, bus });
  presentationAdapters.init({ state, bus });
  try {
    bus.emit('combat:damage', { targetId: state.playerId, isPlayer: true, brokeShield: true, amount: 12 });
    bus.flush();
  } finally {
    presentationOrchestrator.dispose();
    presentationAdapters.dispose();
  }
  // Parallel short mirror (would double-speak if not owned).
  bus.emit('toast', { text: 'Shield down — protect the hull', kind: 'danger', ttl: 3 });
  voiceArbiter.update(0, state);

  assert.equal(toastCards(dom).length, 0);
  assert.equal(dom.toastLive.textContent, '');
  const floors = floorPills(dom);
  assert.equal(floors.length, 1);
  assert.match(floors[0].textContent, /Shield down — protect the hull/);
  assert.equal(floors[0].getAttribute('aria-live'), 'off');
  assert.match(alertLiveRegion(dom, 'assertive').textContent, /Shield down — protect the hull/);
  assert.equal(alertLiveRegion(dom, 'polite').textContent, '');

  bus.emit('shieldRestored', { combatantId: 4 });
  assert.equal(floors[0].style.visibility, 'visible');
  assert.ok(voiceArbiter.queue.pending.some(line => line.id === 'alert:presentation:shield:collapse'));
  bus.emit('shieldRestored', { combatantId: state.playerId });
  voiceArbiter.update(0, state);
  assert.equal(floors[0].style.visibility, 'hidden');
  assert.equal(alertLiveRegion(dom, 'assertive').textContent, '');
  assert.equal(voiceArbiter.queue.size, 0);
});

check('runtime: identical floor re-surface does not rewrite spoken text (no second AT fire)', () => {
  const dom = installDom();
  const bus = createBus();
  createAlerts({ bus });

  bus.emit('voice:surface', {
    id: 'alert:cargo-full',
    channel: 'alert',
    priority: 80,
    text: 'Hold full. Dock to sell.',
    kind: 'warn',
    ttl: 2.5,
  });
  const floors = floorPills(dom);
  assert.equal(floors.length, 1);
  const txtNode = floors[0].children[0] || floors[0];
  const first = txtNode._textContent != null ? txtNode._textContent : floors[0].textContent;

  // Re-surface same identity/text (coalesce path).
  bus.emit('voice:surface', {
    id: 'alert:cargo-full',
    channel: 'alert',
    priority: 80,
    text: 'Hold full. Dock to sell.',
    kind: 'warn',
    ttl: 2.5,
  });
  assert.equal(floorPills(dom).length, 1);
  const second = txtNode._textContent != null ? txtNode._textContent : floors[0].textContent;
  assert.equal(second, first, 'identical re-surface keeps the same spoken string');
});

check('runtime: toast arrival still never steals focus (a11y truth)', () => {
  const dom = installDom();
  const bus = createBus();
  createToasts({ bus });
  const opener = document.createElement('button');
  opener.id = 'opener';
  document.body.appendChild(opener);
  opener.focus();
  assert.equal(document.activeElement, opener);

  bus.emit('toast', { text: 'Bought Pulse Laser S', kind: 'good', ttl: 3 });
  bus.emit('toast', { text: 'Hold full. Dock to sell.', kind: 'warn', ttl: 3 }); // suppressed, still no focus steal

  assert.equal(document.activeElement, opener, 'focus stays on pre-toast control');
  assert.equal(toastCards(dom).length, 1, 'only the ACK toast rendered');
});

// ── Summary ──────────────────────────────────────────────────────────────────

console.log('');
console.log(`[first-hour-alert-dedupe] ${passes} passed, ${failures} failed`);
if (failures) process.exit(1);
console.log('[first-hour-alert-dedupe] PASS');
