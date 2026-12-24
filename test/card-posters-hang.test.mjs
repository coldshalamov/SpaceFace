// Every Pilot card hangs a printed poster of its own, whichever press printed it. The cards are read
// from the tables that deal them, so a card that lands without a picture fails here by itself.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';
import {
  BRANCH_PRINT, PRINTS, SUBJECTS, pilotCardInk, pilotCardPosterId, pilotCardPosterUrl, pilotCardPressSvg,
} from '../src/ui/pilotCardPosters.js';
import { PILOT_LIVE_NODE_IDS } from '../src/data/pilotLive.js';
import { PILOT_EVOLUTIONS, PILOT_NODES } from '../src/data/pilotTree.js';
import { SWARM_ROOM_LEGENDARIES, SWARM_TUMBLER_OFFER } from '../src/data/swarmDraft.js';
import { createGameState } from '../src/core/gameState.js';
import { createPilotCardsView, pilotCardFace } from '../src/ui/pilotCards.js';

/** Every card the game can deal or show on the Pilot tree, each in the id its card face wears. */
const CARDS = [
  ...PILOT_NODES, ...PILOT_EVOLUTIONS,
  ...SWARM_ROOM_LEGENDARIES.map((row) => ({ id: row.offerId, name: row.name })),
  { id: SWARM_TUMBLER_OFFER.id, name: 'Tumbler' },
].map(({ id, name }) => ({ id, name }));

test('every hanging print ships as a small square with a source sheet', () => {
  const dir = new URL('../assets/ui/generated/card-posters/', import.meta.url);
  const manifest = JSON.parse(readFileSync(new URL('manifest.json', dir), 'utf8'));
  const listed = new Set(Object.values(manifest.sheets).flat());
  const ids = new Set([...PRINTS, ...Object.values(BRANCH_PRINT)]);
  assert.equal(pilotCardPosterId(SWARM_TUMBLER_OFFER), 'tumbler');
  assert.deepEqual(new Set(readdirSync(dir)), new Set([
    'manifest.json', ...Array.from(ids, id => id + '.webp'),
  ]));
  for (const id of ids) {
    assert.ok(listed.has(id), id);
    const bytes = readFileSync(new URL(id + '.webp', dir));
    assert.ok(bytes.length < 70 * 1024, id);
    assert.equal(bytes.toString('ascii', 8, 16), 'WEBPVP8 ', id);
    assert.equal(bytes.readUInt16LE(26) & 0x3fff, 480, id);
    assert.equal(bytes.readUInt16LE(28) & 0x3fff, 480, id);
  }
  assert.deepEqual(Object.keys(manifest.press.prints).sort(), Object.keys(SUBJECTS).sort(),
    'the manifest records what the press prints');
});

test('work and Adventure picks have distinct posters even without a branch fallback', () => {
  const ids = [...PILOT_LIVE_NODE_IDS].filter(id => /^(trader|prospector|builder)_/.test(id));
  ids.push('gunner_ricochet', 'gunner_bounce', 'gunner_gold_thread', 'gunner_pierce',
    'conjurer_telekinesis', 'conjurer_strong_mind');
  const posters = ids.map(id => pilotCardPosterId({ id }));
  assert.ok(posters.every(Boolean));
  assert.equal(new Set(posters).size, ids.length);
});

test('every card in the data hangs a print of its own', () => {
  for (const card of CARDS) {
    const print = pilotCardPosterId(card);
    assert.ok(print, `${card.name} (${card.id}) hangs no print`);
    if (print === card.id) continue;
    // The one sharing allowed: a card with the same name in the other door.
    const twin = CARDS.find(other => other.id === print);
    assert.ok(twin && twin.name === card.name,
      `${card.name} (${card.id}) hangs ${twin ? `${twin.name}'s` : 'a branch'} picture: it landed without one of its own`);
  }
  // One press each, and nothing printed for a card no table deals.
  const dealt = new Set(CARDS.map(card => card.id));
  for (const id of Object.keys(SUBJECTS)) {
    assert.ok(!PRINTS.has(id), `${id} is painted and pressed: a card is printed once`);
  }
  for (const id of [...PRINTS, ...Object.keys(SUBJECTS)]) assert.ok(dealt.has(id), `${id} is printed, but no table deals it`);
});

test('the press prints one ink, the same sheet every time, with no words in the picture', () => {
  const inks = new Set(Object.keys(BRANCH_PRINT).map(branch => pilotCardInk({ id: 'none', branches: [{ id: branch }] })));
  for (const id of Object.keys(SUBJECTS)) {
    const svg = pilotCardPressSvg(id);
    assert.equal(svg, pilotCardPressSvg(id), `${id} prints differently twice`);
    assert.ok(svg.startsWith('<svg ') && svg.includes('viewBox="0 0 480 480"'), `${id} is not a 480 px sheet`);
    assert.ok(svg.length < 40 * 1024, `${id} is ${svg.length} bytes`);
    assert.doesNotMatch(svg, /<text|<script|<image|href=/, `${id} carries words or a load`);
    assert.deepEqual([...inks].filter(ink => svg.includes(ink)), [pilotCardInk({ id })], `${id} is printed in more than its ink`);
    assert.ok(closes(svg), `${id} does not close: in play that is a blank card`);
  }
});

/** Tags open and shut in order. */
function closes(svg) {
  const open = [];
  for (const [, token] of svg.matchAll(/<([^>]+)>/g)) {
    if (token.startsWith('/')) { if (open.pop() !== token.slice(1)) return false; }
    else if (!token.endsWith('/')) open.push(token.split(/\s/)[0]);
  }
  return open.length === 0;
}

// The hand-written DOM the other card tests use (no jsdom in this repo): just what the view touches.
class El {
  constructor(tag, doc) {
    this.tagName = tag.toUpperCase();
    this.ownerDocument = doc;
    this.children = [];
    this.parentNode = null;
    this.dataset = {};
    this.attrs = {};
    this.styleProps = {};
    this.className = '';
    this.hidden = false;
    this._text = '';
    this.style = { setProperty: (k, v) => { this.styleProps[k] = v; } };
    this.classList = { add: (...c) => { this.className = `${this.className} ${c.join(' ')}`.trim(); }, remove() {}, contains: () => false };
  }
  set textContent(v) { this._text = String(v); this.children = []; }
  get textContent() { return this._text + this.children.map(c => c.textContent).join(''); }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
  append(...nodes) { for (const n of nodes) { if (typeof n === 'string') this._text += n; else this.appendChild(n); } }
  appendChild(n) { n.parentNode = this; this.children.push(n); return n; }
  removeChild(n) { this.children = this.children.filter(c => c !== n); n.parentNode = null; return n; }
  replaceChildren() { for (const c of this.children) c.parentNode = null; this.children = []; }
  addEventListener() {}
  focus() { this.ownerDocument.activeElement = this; }
  all(pred, out = []) { if (pred(this)) out.push(this); for (const c of this.children) c.all(pred, out); return out; }
}

function doc() {
  const d = {
    activeElement: null, listeners: {},
    createElement(tag) { return new El(tag, d); },
    getElementById() { return null; },
    addEventListener() {},
  };
  d.head = new El('head', d);
  d.body = new El('body', d);
  d.documentElement = new El('html', d);
  return d;
}

/** A live run with this hand dealt and a pick banked: what the view reads. */
function dealt(cards) {
  const state = createGameState(47);
  state.mode = 'flight';
  state.ui.screenStack = [];
  state.run = {
    kind: 'survival', ruleset: 'swarm', phase: 'draft', wave: 6, seed: 47, level: 6, credits: 640,
    pilot: { nodes: [], points: {}, banked: 1, offer: { cards, rerolls: 0 } },
  };
  return state;
}

test('the dealt hand hangs each card its own print, through the view that paints the cards', () => {
  const document = doc();
  const host = document.createElement('div');
  for (let at = 0; at < CARDS.length; at += 3) {
    const hand = CARDS.slice(at, at + 3);
    const state = dealt(hand.map(card => card.id));
    const view = createPilotCardsView({ state, bus: { emit() {}, on: () => () => {} }, host, doc: document, onClose: () => {} });
    assert.equal(view.cards.length, hand.length, `the hand ${hand.map(card => card.name).join(', ')} deals`);
    view.cards.forEach((el, i) => {
      const card = hand[i];
      assert.equal(el.dataset.nodeId, card.id);
      const face = pilotCardFace(state, card.id);
      const print = el.all(n => n.className === 'pc__poster')[0];
      assert.ok(print, `${card.name}'s card hangs no picture`);
      assert.equal(print.tagName, 'IMG');
      assert.equal(print.src, pilotCardPosterUrl(face), `${card.name}'s card hangs another print`);
      // The banner and the picture are one flood of colour.
      assert.equal(el.styleProps['--pc-flood'], pilotCardInk(face));
      const printId = pilotCardPosterId(face);
      if (PRINTS.has(printId)) {
        assert.ok(print.src.endsWith(`/card-posters/${printId}.webp`), `${card.name} hangs its painted sheet`);
        return;
      }
      assert.ok(SUBJECTS[printId], `${card.name} hangs the press's sheet`);
      assert.ok(print.src.startsWith('data:image/svg+xml,'), `${card.name} hangs the press's sheet`);
      assert.equal(decodeURIComponent(print.src.slice('data:image/svg+xml,'.length)), pilotCardPressSvg(printId));
      assert.ok(print.src.includes(encodeURIComponent(pilotCardInk(face))), `${card.name}'s picture is printed in its banner's ink`);
    });
    view.destroy();
  }
});
