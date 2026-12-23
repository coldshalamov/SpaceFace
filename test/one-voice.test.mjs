// The centre callout asks the one arbiter, on the sim clock (STRUCT-ONE-VOICE-CENTRE).
// One shared bus for both modules — the ordinary same-realm bus — with the arbiter's state
// simTime advanced by hand: a tutorial floor refuses a centre claim, a granted claim holds
// barks behind it until its sim-clock ttl passes, a danger arrival cuts in at once, and a
// lower centre claim waits for the higher one's ttl instead of drawing over it.
import test from 'node:test';
import assert from 'node:assert/strict';

import { createBus } from '../src/core/eventBus.js';
import {
  CENTRE_PRIORITY_BASE, voiceArbiter,
} from '../src/ui/voiceArbiter.js';
import {
  bindCalloutVoice, claimCalloutVoice, claimVoice, releaseVoice, voiceFloorIsDanger, unbindCalloutVoice,
} from '../src/ui/calloutVoice.js';
import { createToasts, planReceiptArrival } from '../src/ui/toasts.js';
import { RECEIPT_MAX_FIGHT } from '../src/ui/hudAttention.js';

function harness() {
  const bus = createBus();
  const state = { simTime: 0, tick: 0 };
  const helpers = {};
  const arbiter = Object.create(voiceArbiter);
  arbiter.init({ bus, state, helpers });
  bindCalloutVoice({ bus, state });
  const surfaces = [];
  const floors = [];
  const centreClaims = [];
  bus.on('voice:surface', (p) => surfaces.push(p));
  bus.on('voice:floor', (p) => floors.push(p));
  bus.on('voice:centre', (p) => centreClaims.push(p));
  return {
    bus, state, arbiter, surfaces, floors, centreClaims,
    say(msg) { helpers.voice.say(msg); },
    step() { arbiter.update(1 / 60, state); },
    advance(s) { state.simTime += s; state.tick = Math.round(state.simTime * 60); },
    teardown() { unbindCalloutVoice(); arbiter.destroy(); },
  };
}

test('(a) a tutorial line holding the floor refuses a centre claim', () => {
  const h = harness();
  try {
    h.say({ channel: 'tutorial', text: 'FIRE THE GUN', ttl: 5 });
    h.step();
    assert.deepEqual(h.surfaces.map((p) => p.text), ['FIRE THE GUN']);
    assert.equal(h.floors.at(-1).priority, 70, 'the arbiter reports the tutorial floor');
    assert.equal(claimCalloutVoice('sj:x', 3, 1500), false,
      'a stunt/Swarm centre word never draws over a danger-or-lesson floor');
    assert.equal(h.centreClaims.length, 0, 'a refused claim never reaches the arbiter');
  } finally { h.teardown(); }
});

test('(b) on an empty floor the claim is granted and a same-tick bark waits out its sim-clock ttl', () => {
  const h = harness();
  try {
    assert.equal(claimCalloutVoice('sj:x', 3, 1500), true);
    assert.deepEqual(h.centreClaims, [
      { key: 'sj:x', priority: CENTRE_PRIORITY_BASE + 3, ttlS: 1.5 },
    ]);
    assert.deepEqual(h.floors.at(-1), { priority: CENTRE_PRIORITY_BASE + 3, untilS: 1.5 },
      'the arbiter now reports the centre claim as the floor');
    h.say({ channel: 'bark', text: 'Got one!', ttl: 4 });
    h.step();
    assert.deepEqual(h.surfaces, [], 'the bark queues behind the live centre claim');
    h.advance(1.4);
    h.step();
    assert.deepEqual(h.surfaces, [], 'still inside the 1.5 s sim-clock claim');
    h.advance(0.2);
    h.step();
    assert.deepEqual(h.surfaces.map((p) => p.text), ['Got one!'],
      'the bark surfaces once the claim ttl passes on the sim clock');
  } finally { h.teardown(); }
});

test('(c) an alert said during a centre claim surfaces at once', () => {
  const h = harness();
  try {
    assert.equal(claimCalloutVoice('sj:x', 3, 1500), true);
    h.advance(0.5);
    h.say({ channel: 'alert', text: 'HULL CRITICAL', ttl: 3 });
    h.step();
    assert.deepEqual(h.surfaces.map((p) => p.text), ['HULL CRITICAL'],
      'danger outranks the centre claim and cuts in on the same tick');
    assert.equal(h.floors.at(-1).priority, 80, 'the floor reports the alert, not the claim');
  } finally { h.teardown(); }
});

test('(d) a lower centre claim is refused while a higher one lives, granted after its sim-clock ttl', () => {
  const h = harness();
  try {
    assert.equal(claimCalloutVoice('sj:boss', 5, 1500), true);
    assert.equal(claimCalloutVoice('sj:boss', 5, 1500), true, 'the same key merges in place');
    assert.equal(claimCalloutVoice('sj:x', 2, 1500), false,
      'a lower claim with a new key waits behind the higher one');
    h.advance(1.6);
    h.step();
    assert.equal(h.floors.at(-1).priority, 0, 'the floor is empty again after the ttl');
    assert.equal(claimCalloutVoice('sj:x', 2, 1500), true,
      'granted once the higher claim has expired on the sim clock');
  } finally { h.teardown(); }
});

test('unbound (headless single-module use) every claim is granted and nothing is emitted', () => {
  const h = harness();
  try {
    unbindCalloutVoice();
    const before = h.centreClaims.length;
    assert.equal(claimCalloutVoice('sj:x', 1, 1000), true);
    assert.equal(claimCalloutVoice('sj:y', 1, 1000), true);
    assert.equal(h.centreClaims.length, before, 'no voice:centre leaves an unbound lane');
  } finally { h.teardown(); }
});

test('Swarm lessons hold chatter, yield to an alert and release the floor on completion', t => {
  const h = harness();
  t.after(h.teardown);
  h.state.run = { kind: 'survival', ruleset: 'swarm', phase: 'active' };
  const claim = () => claimVoice('teach:rope', 70, 6000);
  assert.ok(claim());
  h.say({ channel: 'bark', text: 'Kiln', ttl: 8 });
  h.say({ channel: 'info', text: 'Scrap', ttl: 8 });
  h.step();
  assert.deepEqual(h.surfaces, []);
  h.advance(.1);
  h.say({ channel: 'alert', text: 'Incoming', ttl: 1 });
  h.step();
  assert.ok(voiceFloorIsDanger());
  assert.equal(claim(), false);
  h.advance(1.1);
  h.step();
  assert.ok(claim());
  releaseVoice('teach:rope');
  h.step();
  assert.deepEqual(h.surfaces.map(p => p.text), ['Incoming', 'Kiln']);
});

// STRUCT-ONE-VOICE-TALLY: in a Swarm fight, barks over eight words drop unspoken and count.
test('a nine-word bark in a Swarm fight drops and counts; eight words and story surface', () => {
  const h = harness();
  try {
    h.state.run = { kind: 'survival', ruleset: 'swarm', phase: 'active' };
    h.say({ channel: 'bark', text: 'one two three four five six seven eight nine', ttl: 4 });
    assert.equal(h.arbiter.stats.longDropped, 1, 'the long bark is counted');
    h.step();
    assert.deepEqual(h.surfaces, [], 'the nine-word bark never surfaces');
    h.say({ channel: 'bark', text: 'one two three four five six seven eight', ttl: 4 });
    h.step();
    assert.deepEqual(h.surfaces.map((p) => p.text), ['one two three four five six seven eight'],
      'an eight-word bark surfaces');
    h.advance(10);
    h.step();
    h.say({ channel: 'story', text: 'one two three four five six seven eight nine', ttl: 4 });
    h.step();
    assert.ok(h.surfaces.some((p) => p.text === 'one two three four five six seven eight nine'),
      'a nine-word story line surfaces');
    assert.equal(h.arbiter.stats.longDropped, 1, 'story is never dropped');
  } finally { h.teardown(); }

  const calm = harness();
  try {
    calm.say({ channel: 'bark', text: 'one two three four five six seven eight nine', ttl: 4 });
    calm.step();
    assert.deepEqual(calm.surfaces.map((p) => p.text),
      ['one two three four five six seven eight nine'], 'outside a fight nothing changes');
    assert.equal(calm.arbiter.stats.longDropped, 0);
  } finally { calm.teardown(); }
});

// STRUCT-ONE-VOICE-TALLY receipts: a minimal DOM rig in the shape of
// ui-declutter-toast-coalesce.test.mjs — the live lane, driven through the bus.
function receiptRig(state) {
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
      this.style = { setProperty() {} };
      this.textContent = '';
      this.id = '';
      this.isConnected = true;
      this._className = '';
    }
    get className() { return this._className; }
    set className(v) {
      this._className = String(v);
      this.classList.values = new Set(this._className.split(/\s+/).filter(Boolean));
    }
    setAttribute(k, v) { this.attributes.set(k, String(v)); }
    getAttribute(k) { return this.attributes.get(k) || null; }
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
    removeEventListener() {}
    contains(node) {
      for (let n = node; n; n = n.parentNode) if (n === this) return true;
      return false;
    }
    querySelector() { return null; }
    removeAttribute(k) { this.attributes.delete(k); }
    focus() {}
    click() {}
  }
  const toastsEl = new FakeElement('div'); toastsEl.id = 'toasts';
  const liveEl = new FakeElement('div'); liveEl.id = 'toast-live';
  const hudEl = new FakeElement('div'); hudEl.id = 'hud';
  byId.set('toasts', toastsEl); byId.set('toast-live', liveEl); byId.set('hud', hudEl);
  const previous = {
    document: globalThis.document, raf: globalThis.requestAnimationFrame, now: performance.now,
  };
  let nowMs = 1_000_000;
  performance.now = () => nowMs;
  globalThis.document = {
    getElementById: (id) => byId.get(id) || null,
    createElement: (tag) => new FakeElement(tag),
    body: { dataset: {}, appendChild() {} },
    documentElement: { dataset: {}, style: { setProperty() {} }, classList: { contains: () => false } },
    activeElement: null,
    querySelector: () => null,
  };
  globalThis.requestAnimationFrame = (fn) => { fn(); return 1; };
  const bus = createBus();
  const ui = createToasts({ bus, state });
  return {
    bus,
    cards: () => toastsEl.children.filter((el) => String(el.className).includes('sf-toast')
      && !el.classList.contains('sf-toast--out')),
    badge(el) {
      const found = el.children.find((c) => String(c.className).includes('sf-toast__count'));
      return found ? found.textContent : null;
    },
    text(el) {
      const body = el.children.find((c) => String(c.className).includes('sf-toast__text'));
      return body ? body.textContent : '';
    },
    advance(ms) { nowMs += ms; },
    cleanup() {
      ui.destroy();
      performance.now = previous.now;
      if (previous.document === undefined) delete globalThis.document;
      else globalThis.document = previous.document;
      if (previous.raf === undefined) delete globalThis.requestAnimationFrame;
      else globalThis.requestAnimationFrame = previous.raf;
    },
  };
}

test('in a fight three identical receipts show one card with ×3; out of a fight two stack', () => {
  assert.equal(RECEIPT_MAX_FIGHT, 1);
  assert.equal(planReceiptArrival([
    { text: 'Scrap +40', kind: 'credits' }, { text: 'Scrap +40', kind: 'credits' },
    { text: 'Scrap +25', kind: 'credits' },
  ], RECEIPT_MAX_FIGHT).length, 1);

  const fight = receiptRig({ run: { kind: 'survival', ruleset: 'swarm', phase: 'active' } });
  try {
    for (let i = 0; i < 3; i++) {
      fight.bus.emit('toast', { text: 'Scrap +40', kind: 'credits', channel: 'combat', ttl: 4 });
      fight.advance(100);
    }
    assert.equal(fight.cards().length, 1, 'one receipt card in a fight');
    assert.equal(fight.badge(fight.cards()[0]), '×3', 'the repeats bump the count badge');
    assert.equal(fight.text(fight.cards()[0]), 'Scrap +40');
    fight.bus.emit('toast', { text: 'Scrap +25', kind: 'credits', channel: 'combat', ttl: 4 });
    assert.equal(fight.cards().length, 1, 'a different receipt replaces, never stacks');
    assert.equal(fight.text(fight.cards()[0]), 'Scrap +25');
  } finally { fight.cleanup(); }

  const calm = receiptRig({});
  try {
    calm.bus.emit('toast', { text: 'Scrap +40', kind: 'credits', ttl: 4 });
    calm.advance(100);
    calm.bus.emit('toast', { text: 'Scrap +25', kind: 'credits', ttl: 4 });
    assert.equal(calm.cards().length, 2, 'out of a fight two receipts still stack');
  } finally { calm.cleanup(); }
});
