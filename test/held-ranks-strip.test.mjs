// fh2-feel-swarm-curve-31 — the held-ranks strip: one sayable line of what you hold, from the
// run's own rank counts (swarmRunRank), family-ordered, capped per card. Driven through the live
// producers: the rank reader over a real run record, the strip painter, and the break view.
import assert from 'node:assert/strict';
import test from 'node:test';

import { createGameState } from '../src/core/gameState.js';
import { createHeldRanksStrip, createPilotCardsView, heldRankEntries, heldRanksLine, paintHeldRanksStrip } from '../src/ui/pilotCards.js';

class FakeEl {
  constructor(tag, doc) {
    this.tagName = tag.toUpperCase();
    this.ownerDocument = doc;
    this.children = [];
    this.parentNode = null;
    this.dataset = {};
    this.attrs = {};
    this.listeners = {};
    this.styleProps = {};
    this.className = '';
    this._text = '';
    this.hidden = false;
    this.id = '';
    this.title = '';
    this.type = '';
    this.style = { setProperty: (k, v) => { this.styleProps[k] = v; }, width: '' };
    this.classList = {
      contains: (c) => this.className.split(/\s+/).includes(c),
      add: (...c) => { for (const x of c) if (!this.classList.contains(x)) this.className = `${this.className} ${x}`.trim(); },
      remove: (...c) => { this.className = this.className.split(/\s+/).filter((x) => x && !c.includes(x)).join(' '); },
    };
  }
  set textContent(v) { this._text = String(v); this.children = []; }
  get textContent() { return this._text + this.children.map((c) => c.textContent).join(''); }
  set innerHTML(v) { this._html = v; }
  get innerHTML() { return this._html || ''; }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
  append(...nodes) { for (const n of nodes) { if (typeof n === 'string') this._text += n; else this.appendChild(n); } }
  appendChild(n) { n.parentNode = this; this.children.push(n); return n; }
  removeChild(n) { this.children = this.children.filter((c) => c !== n); n.parentNode = null; return n; }
  replaceChildren() { for (const c of this.children) c.parentNode = null; this.children = []; }
  addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); }
  focus() { this.ownerDocument.activeElement = this; }
  all(pred, out = []) { if (pred(this)) out.push(this); for (const c of this.children) c.all(pred, out); return out; }
}

function fakeDoc() {
  const doc = {
    activeElement: null,
    head: null,
    documentElement: null,
    body: null,
    createElement(tag) { return new FakeEl(tag, doc); },
    getElementById() { return null; },
    addEventListener() {},
    removeEventListener() {},
  };
  doc.head = new FakeEl('head', doc);
  doc.body = new FakeEl('body', doc);
  doc.documentElement = new FakeEl('html', doc);
  return doc;
}

function fakeBus() {
  const events = [];
  return { events, emit(event, payload) { events.push({ event, payload }); }, on() { return () => {}; } };
}

const times = (id, n) => Array.from({ length: n }, () => id);
const stripItems = (strip) => strip.children.filter((c) => c.className.includes('sf-held-ranks__item'));
const itemPips = (item) => item.all((n) => n.className === 'sf-held-ranks__pip');

test('the line reads the run record through swarmRunRank, family-ordered and capped per card', () => {
  const run = {
    pilot: {
      nodes: [
        ...times('gunner_plus_shot', 3), ...times('gunner_bounce', 2), 'gunner_pierce',
        ...times('gunner_flame', 2), 'bruiser_knockback', 'rigger_long_reel_rank',
        ...times('conjurer_strong_mind', 2), ...times('conjurer_wide_mind_rank', 3),
        ...times('juggernaut_plating', 6), 'juggernaut_shield',
        'gunner_steady_hands', 'gunner_steady_hands',
      ],
    },
  };
  assert.equal(
    heldRanksLine(run),
    'Shot 3  Bounce 2  Pierce 1  Flame 2  Knockback 1  Long Reel 1  Strong Mind 2  Wide Mind 2  Plating 3  Shield 1',
    'gun family first (hand order inside it), then line, mind, body; non-ranked picks never print',
  );
  const byId = Object.fromEntries(heldRankEntries(run).map((e) => [e.id, e]));
  assert.deepEqual([byId.gunner_plus_shot.rank, byId.gunner_plus_shot.max], [3, 3], 'Shot stops at its own cap');
  assert.deepEqual([byId.conjurer_wide_mind_rank.rank, byId.conjurer_wide_mind_rank.max], [2, 2], 'Wide Mind stops at two');
  assert.deepEqual([byId.juggernaut_plating.rank, byId.juggernaut_plating.max], [3, 3], 'sixth Plating node cannot sell a fourth rank');
  assert.equal(heldRanksLine({ pilot: { nodes: [] } }), '');
  assert.equal(heldRanksLine(null), '');
  assert.deepEqual(heldRankEntries(undefined), []);
});

test('the strip element shows pips at each cap, hides empty, and appears from the first pick', () => {
  const doc = fakeDoc();
  const run = { pilot: { nodes: [...times('gunner_plus_shot', 3), ...times('gunner_bounce', 2)] } };
  const strip = createHeldRanksStrip(doc, run);
  assert.equal(strip.hidden, false);
  assert.equal(strip.getAttribute('aria-label'), 'Shot 3  Bounce 2');
  const items = stripItems(strip);
  assert.equal(items.length, 2);
  assert.equal(items[0].dataset.rankId, 'gunner_plus_shot');
  assert.equal(itemPips(items[0]).filter((p) => p.dataset.held === '1').length, 3, 'Shot fills all three of its pips');
  assert.equal(itemPips(items[0]).length, 3, 'Shot pip total is its cap');
  assert.equal(itemPips(items[1]).filter((p) => p.dataset.held === '1').length, 2);
  assert.equal(itemPips(items[1]).length, 3, 'Bounce pip total is its cap of three');

  const empty = createHeldRanksStrip(doc, { pilot: { nodes: ['gunner_steady_hands'] } });
  assert.equal(empty.hidden, true, 'nothing ranked held: no strip');
  run.pilot.nodes = ['gunner_plus_shot'];
  assert.equal(paintHeldRanksStrip(empty, { pilot: { nodes: [] } }), false);
  assert.equal(empty.hidden, true);
  assert.equal(paintHeldRanksStrip(empty, run), true, 'the first ranked pick makes the strip appear');
  assert.equal(empty.getAttribute('aria-label'), 'Shot 1');
});

test('at the break the strip sits under the hand and follows the picks the owner banks', () => {
  const doc = fakeDoc();
  const state = createGameState(47);
  state.ui.screenStack = [];
  state.run = {
    kind: 'survival', ruleset: 'swarm', phase: 'draft', wave: 3, seed: 47, level: 4, credits: 640,
    pilot: {
      nodes: ['gunner_plus_shot', 'gunner_bounce', 'gunner_pierce'],
      points: { gunner: 6, bruiser: 2, rigger: 2 },
      banked: 1,
      offer: { cards: ['gunner_flame', 'bruiser_knockback', 'juggernaut_plating'], rerolls: 0 },
    },
  };
  const host = doc.createElement('div');
  const view = createPilotCardsView({ state, bus: fakeBus(), host, doc });
  const { heldStrip, hand } = view.elements;
  const root = view.root;
  assert.equal(root.children.indexOf(heldStrip), root.children.indexOf(hand) + 1, 'the strip sits under the hand, over nothing');
  assert.equal(heldStrip.hidden, false);
  assert.match(heldStrip.textContent, /Shot1|Shot 1|Shot\s*1/);
  assert.match(heldStrip.textContent, /Bounce/);
  assert.match(heldStrip.textContent, /Pierce/);
  assert.equal(heldStrip.getAttribute('aria-label'), 'Shot 1  Bounce 1  Pierce 1');

  // The owner banks the Flame pick and deals the next hand; the next render carries it in the strip.
  state.run.pilot.nodes.push('gunner_flame');
  state.run.pilot.offer = { cards: ['gunner_bounce', 'gunner_pierce', 'juggernaut_shield'], rerolls: 0 };
  view.render();
  assert.equal(heldStrip.getAttribute('aria-label'), 'Shot 1  Bounce 1  Pierce 1  Flame 1');

  // Before any ranked pick the strip is simply not there.
  const bare = createGameState(47);
  bare.ui.screenStack = [];
  bare.run = {
    kind: 'survival', ruleset: 'swarm', phase: 'draft', wave: 1, seed: 47, level: 1, credits: 0,
    pilot: { nodes: [], points: {}, banked: 1, offer: { cards: ['gunner_plus_shot', 'gunner_bounce', 'gunner_pierce'], rerolls: 0 } },
  };
  const bareView = createPilotCardsView({ state: bare, bus: fakeBus(), host: doc.createElement('div'), doc });
  assert.equal(bareView.elements.heldStrip.hidden, true, 'a hand about to deal the first pick shows no strip yet');
});
