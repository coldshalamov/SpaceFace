// fh2-feel-swarm-curve-35 — the final break before a boss previews the next champion: one line under the
// held-ranks strip at the pilot-card break names the coming champion and its trick, from the
// pinned rotation data (test/swarm-champion-preview.test.mjs pins swarmNextBossFor's label,
// wave and line). Driven through the live break view over a real run record, the same shape
// tools/ui-bench.js seeds for pilot-cards-ranked.
import assert from 'node:assert/strict';
import test from 'node:test';

import { createGameState } from '../src/core/gameState.js';
import { swarmNextBossFor } from '../src/data/swarmMode.js';
import { swarmChampionPreviewLine } from '../src/data/swarmJuice.js';
import { createPilotCardsView } from '../src/ui/pilotCards.js';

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
  return { emit() {}, on() { return () => {}; } };
}

/** A run at the break after `wave` rounds were cleared, holding a dealt pilot hand. */
function breakState(wave, { ruleset = 'swarm', arenaId = 'helios_core' } = {}) {
  const state = createGameState(47);
  state.ui.screenStack = [];
  state.run = {
    kind: 'survival', ruleset, phase: 'draft', wave, seed: 47, level: 4, credits: 640, arenaId,
    pilot: {
      nodes: ['gunner_plus_shot', 'gunner_bounce', 'gunner_pierce'],
      points: { gunner: 6, bruiser: 2, rigger: 2 },
      banked: 1,
      offer: { cards: ['gunner_flame', 'bruiser_knockback', 'juggernaut_plating'], rerolls: 0 },
    },
  };
  return state;
}

test('at the round-9 break the line under the held-ranks strip names the next champion and its trick', () => {
  const doc = fakeDoc();
  const state = breakState(9);
  const view = createPilotCardsView({ state, bus: fakeBus(), host: doc.createElement('div'), doc });
  const { heldStrip, championPreview, hand } = view.elements;

  const boss = swarmNextBossFor(10, 'helios_core');
  assert.equal(boss.id, 'corsair_wing', 'the champion after the round-5 Iron Maw');
  assert.equal(
    championPreview.textContent,
    `Next champion: ${boss.label} waits at round ${boss.wave}. ${boss.line}`,
    'label, target round and authored trick line, from the pinned preview data',
  );
  assert.match(championPreview.textContent, /Corsair Wing waits at round 10/);
  assert.match(championPreview.textContent, /Break the formation/, 'its trick rides along');
  assert.equal(championPreview.hidden, false);
  assert.equal(championPreview.getAttribute('aria-label'), championPreview.textContent);
  assert.equal(
    view.root.children.indexOf(championPreview),
    view.root.children.indexOf(heldStrip) + 1,
    'the preview sits under the held-ranks strip, over nothing',
  );
  assert.ok(view.root.children.indexOf(heldStrip) > view.root.children.indexOf(hand));
});

test('the first champion is previewed at the breaks before it — and the line stays quiet outside its window', () => {
  const doc = fakeDoc();
  // The next round deserves the one clue, even when a champion is waiting beyond it.
  const early = createPilotCardsView({ state: breakState(3), bus: fakeBus(), host: doc.createElement('div'), doc });
  assert.match(early.elements.championPreview.textContent, /Round 4.*Mind the Gap.*Throw the rocks/);
  const ready = createPilotCardsView({ state: breakState(4), bus: fakeBus(), host: doc.createElement('div'), doc });
  assert.match(ready.elements.championPreview.textContent, /'Iron Maw' waits at round 5/);
  assert.match(ready.elements.championPreview.textContent, /Cross its bow before it fires\./);
  assert.equal(early.elements.championPreview.hidden, false);

  // The endless boss rotation continues, but the hand only prints the immediate next room.
  const late = createPilotCardsView({ state: breakState(30), bus: fakeBus(), host: doc.createElement('div'), doc });
  assert.equal(late.elements.championPreview.hidden, true, 'round 30 previews nothing');
  assert.match(swarmChampionPreviewLine({ ruleset: 'swarm', wave: 30, arenaId: 'helios_core' }), /round 35/);

  // Not a Swarm run, not a break: quiet.
  const arc = createPilotCardsView({ state: breakState(5, { ruleset: 'scored' }), bus: fakeBus(), host: doc.createElement('div'), doc });
  assert.equal(arc.elements.championPreview.hidden, true, 'a non-swarm break previews no champion');
  assert.equal(swarmChampionPreviewLine(null), null);
  assert.equal(swarmChampionPreviewLine({ ruleset: 'swarm', wave: 0 }), null);
});
