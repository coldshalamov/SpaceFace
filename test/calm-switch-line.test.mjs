import test from 'node:test';
import assert from 'node:assert/strict';

import { createBus } from '../src/core/eventBus.js';
import { createLoadingPresenter } from '../src/ui/loadingPresenter.js';
import {
  CALM_SWITCH_LINE, flightCardCalmLine,
} from '../src/ui/loadingFlightCard.js';

test('the calm line is written once, for a profile with no runs only', () => {
  assert.equal(CALM_SWITCH_LINE, 'Bright lights ahead. Settings has a calm switch.');
  assert.equal(flightCardCalmLine(0), CALM_SWITCH_LINE);
  assert.equal(flightCardCalmLine(1), null);
  assert.equal(flightCardCalmLine(7), null);
  assert.equal(flightCardCalmLine(undefined), null);
  assert.equal(flightCardCalmLine(null), null);
  assert.equal(flightCardCalmLine(NaN), null);
});

class Element extends EventTarget {
  constructor(tag = 'div') {
    super(); this.tagName = tag; this.style = {}; this.dataset = {}; this.attrs = new Map();
    this.classes = new Set(); this.children = []; this.parentNode = null; this.className = '';
    this.textContent = '';
    this.classList = { contains: (v) => this.classes.has(v), add: (v) => this.classes.add(v), remove: (v) => this.classes.delete(v) };
  }
  setAttribute(k, v) { this.attrs.set(k, String(v)); }
  getAttribute(k) { return this.attrs.get(k) ?? null; }
  removeAttribute(k) { this.attrs.delete(k); }
  appendChild(c) { c.parentNode = this; this.children.push(c); return c; }
  insertBefore(c, ref) { c.parentNode = this; const i = ref ? this.children.indexOf(ref) : -1; if (i < 0) this.children.push(c); else this.children.splice(i, 0, c); return c; }
  removeChild(c) { const i = this.children.indexOf(c); if (i >= 0) this.children.splice(i, 1); c.parentNode = null; return c; }
  get firstChild() { return this.children[0] || null; }
  querySelector() { return null; }
  querySelectorAll() { return []; }
}

function paintedCard(runsStarted) {
  const overlay = new Element('div'), html = new Element('html'), doc = new Element('document'), host = {};
  overlay.classList.add('hidden'); overlay.style.display = 'none';
  Object.assign(host, { performance: { now: () => 1000 }, setTimeout: (fn) => setTimeout(fn, 0), clearTimeout, setInterval: (fn) => setInterval(fn, 1000), clearInterval });
  Object.assign(doc, {
    defaultView: host, documentElement: html, hidden: false,
    createElement: (tag) => new Element(tag),
    getElementById: (id) => (id === 'boot-overlay' ? overlay : null),
  });
  const bus = createBus();
  const presenter = createLoadingPresenter({ bus, document: doc, state: { mode: 'loading', settings: {} } });
  presenter.setPromptSource({ device: () => 'keyboard', onChange: () => {}, runsStarted });
  return { bus, presenter, overlay };
}

function cardRows(overlay) {
  const card = overlay.children.find(el => el.className === 'boot-flt');
  assert.ok(card, 'the flight card is painted on the overlay');
  const list = card.children.find(el => el.className === 'boot-flt__list');
  assert.ok(list, 'the flight card list is painted');
  return list.children;
}

const SWARM_LAUNCH = { crucibleLaunch: true, crucibleSetup: { survivalRuleset: 'swarm', survivalSetup: { arenaId: 'helios_core' } } };
const ADVENTURE_LAUNCH = { starter: 'starter_hitch', shipId: 'ship_kestrel' };

test('a profile with no runs reads the calm line at the foot of the card', () => {
  const { bus, presenter, overlay } = paintedCard(() => 0);
  try {
    bus.emit('game:new', SWARM_LAUNCH);
    const rows = cardRows(overlay);
    assert.equal(rows.length, 4, 'three control rows and the calm line');
    assert.deepEqual(rows.slice(0, 3).map(r => r.children[0].textContent), ['Fly', 'Fire', 'Rope']);
    const calm = rows[3];
    assert.equal(calm.className, 'boot-flt__row boot-flt__calm');
    assert.equal(calm.children.length, 1, 'plain text, no box and no button');
    assert.equal(calm.children[0].textContent, CALM_SWITCH_LINE);
  } finally { presenter.destroy(); }
});

test('a profile with a run reads no calm line', () => {
  const { bus, presenter, overlay } = paintedCard(() => 1);
  try {
    bus.emit('game:new', SWARM_LAUNCH);
    const rows = cardRows(overlay);
    assert.equal(rows.length, 3);
    assert.equal(rows.some(r => r.children.some(c => c.textContent === CALM_SWITCH_LINE)), false);
  } finally { presenter.destroy(); }
});

test('the next launch in the same session reads no calm line', () => {
  let runs = 0;
  const { bus, presenter, overlay } = paintedCard(() => runs);
  try {
    bus.emit('game:new', SWARM_LAUNCH);
    assert.equal(cardRows(overlay).length, 4, 'first launch shows the line');
    presenter.hide();
    runs = 1;
    bus.emit('game:new', SWARM_LAUNCH);
    const rows = cardRows(overlay);
    assert.equal(rows.length, 3, 'second launch in this session has no calm line');
    assert.equal(rows.some(r => r.children.some(c => c.textContent === CALM_SWITCH_LINE)), false);
  } finally { presenter.destroy(); }
});

test('the scored Gauntlet shares the Swarm scene but not its first-run counter', () => {
  const { bus, presenter, overlay } = paintedCard(() => 0);
  try {
    bus.emit('game:new', { ...SWARM_LAUNCH, crucibleSetup: { survivalRuleset: 'scored' } });
    assert.equal(cardRows(overlay).length, 3);
  } finally { presenter.destroy(); }
});

test('an Adventure first launch reads no calm line (no Adventure counter)', () => {
  const { bus, presenter, overlay } = paintedCard(() => 0);
  try {
    bus.emit('game:new', ADVENTURE_LAUNCH);
    const rows = cardRows(overlay);
    assert.equal(rows.length, 3);
    assert.equal(rows.some(r => r.children.some(c => c.textContent === CALM_SWITCH_LINE)), false);
  } finally { presenter.destroy(); }
});

test('the line stays for the whole first launch after the counter bumps', () => {
  let runs = 0;
  const { bus, presenter, overlay } = paintedCard(() => runs);
  try {
    bus.emit('game:new', SWARM_LAUNCH);
    assert.equal(cardRows(overlay).length, 4);
    runs = 1;
    bus.emit('game:loadingProgress', { id: 'render-pipelines', progress: .5 });
    const rows = cardRows(overlay);
    assert.equal(rows.length, 4, 'a later repaint does not take the line away mid-launch');
    assert.equal(rows[3].children[0].textContent, CALM_SWITCH_LINE);
  } finally { presenter.destroy(); }
});
