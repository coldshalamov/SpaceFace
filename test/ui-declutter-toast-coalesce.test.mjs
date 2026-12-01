// UI-DECLUTTER-1: one receipt owner in a flight.
//   • an identical kill line folds into one card with a count ("×2"), never two identical lines;
//   • a kill burst keeps at most two cards and turns over at a readable rate;
//   • the lane is a column (cards stack at their own height), so two live cards cannot overlap.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';

import { createBus } from '../src/core/eventBus.js';
import { createToasts } from '../src/ui/toasts.js';
import { createKillFeed } from '../src/ui/killFeed.js';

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
  const toasts = new FakeElement('div');
  toasts.id = 'toasts';
  const live = new FakeElement('div');
  live.id = 'toast-live';
  const hud = new FakeElement('div');
  hud.id = 'hud';
  byId.set('toasts', toasts);
  byId.set('toast-live', live);
  byId.set('hud', hud);
  const previous = { document: globalThis.document, raf: globalThis.requestAnimationFrame };
  globalThis.document = {
    getElementById: (id) => byId.get(id) || null,
    createElement: (tag) => new FakeElement(tag),
    body: { dataset: {} },
    documentElement: { dataset: {}, style: { setProperty() {} } },
    activeElement: null,
  };
  globalThis.requestAnimationFrame = (fn) => { fn(); return 1; };
  return {
    cards: () => toasts.children.filter((el) => String(el.className).includes('sf-toast')
      && !el.classList.contains('sf-toast--out')),
    restore() {
      if (previous.document === undefined) delete globalThis.document; else globalThis.document = previous.document;
      if (previous.raf === undefined) delete globalThis.requestAnimationFrame;
      else globalThis.requestAnimationFrame = previous.raf;
    },
  };
}

const SWARM = { run: { kind: 'survival', phase: 'active', ruleset: 'swarm' } };

function withDom(run) {
  let nowMs = 1_000_000;
  const realNow = performance.now;
  performance.now = () => nowMs;
  const dom = installDom();
  const bus = createBus();
  const ui = createToasts({ bus, state: run });
  return {
    bus,
    ui,
    dom,
    advance(ms) { nowMs += ms; },
    emit(text, kind = 'kill', channel = 'combat') {
      bus.emit('toast', { text, kind, channel, ttl: 4 });
    },
    killCountBadge() {
      const card = dom.cards().find((el) => String(el.className).includes('sf-toast--kill'));
      if (!card) return null;
      const badge = card.children.find((el) => String(el.className).includes('sf-toast__count'));
      return badge ? badge.textContent : null;
    },
    cardText(el) {
      const body = el && el.children.find((child) => String(child.className).includes('sf-toast__text'));
      return body ? body.textContent : '';
    },
    cleanup() {
      ui.destroy();
      performance.now = realNow;
      dom.restore();
    },
  };
}

test('an identical kill line folds into one card with a count', () => {
  const h = withDom(undefined);
  try {
    assert.equal(globalThis.document.body.dataset.sfToastOwner, '1',
      'the receipt owner is published before any card pushes');
    h.emit('You smashed the Hull Debris into the wall');
    assert.equal(h.dom.cards().length, 1, 'first kill mounts');
    assert.equal(h.killCountBadge(), null, 'a single kill carries no count');

    h.advance(400);
    h.emit('You smashed the Hull Debris into the wall');
    assert.equal(h.dom.cards().length, 1, 'the live card absorbs the repeat');
    assert.equal(h.killCountBadge(), '×2', 'the burst reads as one receipt with a count');

    // Once the card is gone the same line inside the burst window returns as the counted receipt,
    // not a third identical sentence.
    h.advance(4_200);
    h.ui.tick();
    assert.equal(h.dom.cards().length, 0, 'the card expired');
    h.advance(1_000);
    h.emit('You smashed the Hull Debris into the wall');
    assert.equal(h.dom.cards().length, 1, 'the repeated kill returns as one card');
    assert.equal(h.killCountBadge(), '×3', 'the ledger keeps counting through the window');
  } finally { h.cleanup(); }
});

test('a Swarm kill burst holds at most two cards and turns over at a readable rate', () => {
  const h = withDom(SWARM);
  try {
    h.emit('You shot the Wasp');
    h.advance(200);
    h.emit('You smashed the Hull Debris into the wall');
    assert.equal(h.dom.cards().length, 1, 'a second kill 200 ms later waits its turn');
    assert.equal(h.killCountBadge(), null);

    // ... and it arrives when the first card's seat frees.
    h.advance(4_100);
    h.ui.tick();
    assert.equal(h.dom.cards().length, 1, 'the queued kill takes the freed seat');
    assert.match(h.cardText(h.dom.cards()[0]), /Hull Debris|shot the Wasp/);

    // Let that card retire, then put a different kill live and queue a Hull twin behind it.
    // An identical kill that arrives while its twin is still queued must not queue a second
    // card: the ledger counts it and the one queued card shows the total when its seat frees.
    h.advance(4_200);
    h.ui.tick();
    h.emit('You shot the Hornet');
    h.advance(100);
    h.emit('You smashed the Hull Debris into the wall');
    h.advance(100);
    h.emit('You smashed the Hull Debris into the wall');
    h.advance(4_200);
    h.ui.tick();
    const merged = h.dom.cards()[0];
    assert.match(h.cardText(merged), /Hull Debris/);
    assert.equal(h.killCountBadge(), '×2', 'the queued twin is one receipt with the burst count');

    // Emit a rapid burst of six distinct kills: never more than the live cap, and no duplicate
    // sentence ever occupies two cards at once.
    for (let i = 0; i < 6; i++) {
      h.advance(60);
      h.emit('You shot Raider ' + i);
    }
    const texts = h.dom.cards().map((el) => h.cardText(el));
    assert.ok(h.dom.cards().length <= 2, 'the visible stack stays inside its cap');
    assert.equal(new Set(texts).size, texts.length, 'no duplicate line holds two seats');
  } finally { h.cleanup(); }
});

test('six distinct receipts never stack past the cap in Adventure either', () => {
  const h = withDom(undefined);
  try {
    for (let i = 0; i < 6; i++) {
      h.advance(120);
      h.emit('Hauler ' + i + ' is down', 'info', 'system');
    }
    assert.ok(h.dom.cards().length <= 2, 'the lane keeps its two-card ceiling');
  } finally { h.cleanup(); }
});

test('the quiet feed stands down when the receipt owner takes the kill', () => {
  const nodes = [];
  const makeNode = (tag) => {
    const node = {
      tagName: String(tag).toUpperCase(), children: [], style: {}, dataset: {}, textContent: '',
      className: '', id: '', parentNode: null,
      classList: { values: new Set(), add(...c) { c.forEach((v) => this.values.add(v)); }, remove(...c) { c.forEach((v) => this.values.delete(v)); }, contains(c) { return this.values.has(c); } },
      appendChild(child) { child.parentNode = node; node.children.push(child); },
      removeChild(child) { node.children = node.children.filter((c) => c !== child); child.parentNode = null; },
      setAttribute() {},
    };
    nodes.push(node);
    return node;
  };
  const head = makeNode('head');
  const body = makeNode('body');
  const doc = {
    head, body, documentElement: makeNode('html'), createElement: makeNode,
    getElementById: (id) => nodes.find((n) => n.id === id) || null,
  };
  body.ownerDocument = doc;
  const bus = { on() { return () => {}; } };
  const entry = { victim: 'Wasp', cause: 'Guns', playerCaused: true, killerLabel: 'You' };

  const taken = createKillFeed({ bus, state: {}, root: body, sink: () => true });
  taken.push(entry);
  assert.equal(taken.el, null, 'the fallback feed never mounts when the sink takes the line');
  taken.destroy();

  const kept = createKillFeed({ bus, state: {}, root: body, sink: () => false });
  kept.push(entry);
  assert.ok(kept.el && kept.el.children.length === 1, 'a host with no receipt owner keeps the quiet row');
  kept.destroy();
});

test('the receipt lane is a column with a gap and cards never position themselves', () => {
  const uiCss = readFileSync(new URL('../styles/ui.css', import.meta.url), 'utf8');
  const lane = uiCss.match(/#toasts\s*\{([^}]*)\}/);
  assert.ok(lane, '#toasts has one base rule');
  assert.match(lane[1], /display:\s*flex/);
  assert.match(lane[1], /flex-direction:\s*column/);
  assert.match(lane[1], /gap:\s*\d/);

  const flow = uiCss.match(/\.sf-stage__flow\s*\{([^}]*)\}/);
  assert.ok(flow, '.sf-stage__flow has one base rule');
  assert.match(flow[1], /flex-direction:\s*column/);
  assert.match(flow[1], /gap:\s*\d/);

  const hudCss = readFileSync(new URL('../src/ui/views/hudStyles.js', import.meta.url), 'utf8');
  const card = hudCss.match(/\.sf-toast\s*\{([^}]*)\}/);
  assert.ok(card, '.sf-toast has one base rule');
  assert.match(card[1], /flex:\s*0\s+0\s+auto/, 'a card never shrinks into its neighbour');
  assert.doesNotMatch(card[1], /position:\s*absolute/, 'a card is a flow line, not a floating box');
});
