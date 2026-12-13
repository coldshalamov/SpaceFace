// fh2-feel-swarm-curve-05 — the hand card face: rank pips read the card's own cap (Shot stops
// below the rest, and a deeper ladder later needs no screen change), the delta line is the NEXT
// rank's, a composes line names the partner already held, and a legendary wears the rare frame.
// The view runs on the same small hand-written DOM as ovh-01b (no jsdom in this repo).
import assert from 'node:assert/strict';
import test from 'node:test';

import { createGameState } from '../src/core/gameState.js';
import { getPilotCard } from '../src/data/pilotTree.js';
import { swarmRankCardIds } from '../src/data/swarmRanks.js';
import { createPilotCardsView, pilotCardFace } from '../src/ui/pilotCards.js';
import { PILOT_CARDS_CSS } from '../src/ui/pilotCardsCss.js';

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
    listeners: {},
    createElement(tag) { return new FakeEl(tag, doc); },
    getElementById() { return null; },
    addEventListener(type, fn) { (doc.listeners[type] ||= []).push(fn); },
    removeEventListener(type, fn) { doc.listeners[type] = (doc.listeners[type] || []).filter((f) => f !== fn); },
  };
  doc.head = new FakeEl('head', doc);
  doc.body = new FakeEl('body', doc);
  doc.documentElement = new FakeEl('html', doc);
  return doc;
}

function fakeBus() {
  const events = [];
  return {
    events,
    emit(event, payload) { events.push({ event, payload }); },
    on() { return () => {}; },
  };
}

const times = (id, n) => Array.from({ length: n }, () => id);

function runState({ nodes = [], cards = ['gunner_plus_shot', 'gunner_bounce', 'legendary_domino'], points = { gunner: 5, bruiser: 2 } } = {}) {
  const state = createGameState(47);
  state.mode = 'flight';
  state.ui.screenStack = [];
  state.run = {
    kind: 'survival', ruleset: 'swarm', phase: 'draft', wave: 6, seed: 47, level: 6, credits: 640,
    pilot: { nodes: [...nodes], points: { ...points }, banked: 1, offer: { cards: [...cards], rerolls: 0 } },
  };
  return state;
}

test('rank pips read the cap from the card, and the composes line names the held partner', () => {
  // Shot's cap is its own smaller number; every other ranked card reads its own maxRank. Nothing
  // on the face hard-codes 3, so a cap-5 ladder (job 26) changes no screen code.
  for (const id of swarmRankCardIds()) {
    const face = pilotCardFace(runState({ nodes: times(id, 1) }), id);
    if (getPilotCard(id).maxRank === 1) {
      assert.equal(face.rank, null, id + ': once-per-run cards have no ladder');
      continue;
    }
    assert.equal(face.rank.max, getPilotCard(id).maxRank, `${id}: pips read the card's own cap`);
    assert.equal(face.rank.held, 1, `${id}: one held copy fills one pip`);
  }
  const shot = pilotCardFace(runState(), 'gunner_plus_shot');
  assert.deepEqual(shot.rank, { held: 0, max: 3 });
  assert.equal(shot.tag, 'Rank 1 of 3');
  assert.match(shot.text, /two bolts/, 'the delta line is the NEXT rank');
  assert.equal(shot.composes, null, 'no partner held, no composes line');

  // Hold +1 Shot, and Bounce's face teaches the pair in job 01's own line — both ways round.
  const held = runState({ nodes: ['gunner_plus_shot'] });
  const bounce = pilotCardFace(held, 'gunner_bounce');
  assert.deepEqual(bounce.rank, { held: 0, max: 5 }, 'Bounce ladder is five (fh2-feel-swarm-curve-26)');
  assert.match(bounce.text, /bounce once/, 'Bounce delta is rank 1');
  assert.deepEqual(bounce.composes, { id: 'gunner_plus_shot', name: '+1 Shot', line: 'Every bolt in the spread bounces.' });
  const shot2 = pilotCardFace(runState({ nodes: ['gunner_bounce'] }), 'gunner_plus_shot');
  assert.equal(shot2.composes.line, 'Every bolt in the spread bounces.', 'the pair reads the same from the other card');
  const pierce = pilotCardFace(held, 'gunner_pierce');
  assert.equal(pierce.composes.line, 'Every bolt in the spread pierces.');

  // Strong Mind / ranked Wide Mind (curve-06: the ranked card carries its own id) reads the same way.
  const wide = pilotCardFace(runState({ nodes: ['conjurer_strong_mind'] }), 'conjurer_wide_mind_rank');
  assert.deepEqual(wide.composes, { id: 'conjurer_strong_mind', name: 'Strong Mind', line: 'More boxes, each thrown harder.' });

  // The stylesheet sizes a cap-4 and cap-5 pip row instead of clipping it.
  assert.match(PILOT_CARDS_CSS, /\.pc__pips\[data-rank\$="\/4"\] \.pc__pip \{ width:14px; \}/);
  assert.match(PILOT_CARDS_CSS, /\.pc__pips\[data-rank\$="\/5"\] \.pc__pip \{ width:12px; \}/);
  assert.match(PILOT_CARDS_CSS, /\.pc__card\[data-frame="legendary"\]/, 'the rare frame is styled');
  assert.match(PILOT_CARDS_CSS, /\.pc__composes \{/, 'the composes line is styled');
});

test('a legendary resolves by offer id or bare id into the rare frame, once per run', () => {
  const byOffer = pilotCardFace(runState(), 'legendary_domino');
  const byBare = pilotCardFace(runState(), 'domino');
  for (const face of [byOffer, byBare]) {
    assert.equal(face.frame, 'legendary');
    assert.equal(face.kind, 'legendary');
    assert.equal(face.id, 'legendary_domino', 'the canonical offer id');
    assert.equal(face.name, 'Domino');
    assert.equal(face.tag, 'Legendary');
    assert.equal(face.rank, null, 'a legendary has no rank ladder');
    assert.match(face.text, /shoves nearby bodies outward/);
  }
  assert.equal(pilotCardFace(runState(), 'legendary_no_such_room'), null, 'an unknown id deals no face');
});

test('the dealt hand prints pips to each cap, one composes line, and the legendary frame', () => {
  const state = runState({ nodes: ['gunner_plus_shot', 'gunner_bounce'] });
  const doc = fakeDoc();
  const view = createPilotCardsView({ state, bus: fakeBus(), host: doc.createElement('div'), doc, onClose: () => {} });
  const [shotCard, bounceCard, dominoCard] = view.cards;
  assert.equal(shotCard.dataset.frame, 'standard');
  assert.equal(bounceCard.dataset.frame, 'standard');
  assert.equal(dominoCard.dataset.frame, 'legendary', 'the legendary card wears the rare frame');

  const pipsOf = (card) => card.all((n) => n.className === 'pc__pips')[0];
  assert.equal(pipsOf(shotCard).children.length, 3, 'Shot pips stop at its own cap of 3 (fh2-feel-swarm-curve-26b)');
  assert.equal(pipsOf(shotCard).dataset.rank, '2/3', 'held 1 of 3: this pick buys rank 2');
  assert.equal(pipsOf(bounceCard).children.length, 5, 'Bounce pips read its cap of 5');
  assert.equal(pipsOf(bounceCard).dataset.rank, '2/5');
  assert.equal(pipsOf(dominoCard), undefined, 'a legendary prints no pips');

  const composesOf = (card) => card.all((n) => n.className === 'pc__composes').map((n) => n.textContent);
  assert.deepEqual(composesOf(shotCard), ['Combines with Bounce — Every bolt in the spread bounces.']);
  assert.deepEqual(composesOf(bounceCard), ['Combines with +1 Shot — Every bolt in the spread bounces.']);
  assert.deepEqual(composesOf(dominoCard), [], 'a legendary has no partner line');
  assert.match(bounceCard.getAttribute('aria-label'), /Combines with \+1 Shot: Every bolt in the spread bounces\./);

  const branchOf = (card) => card.all((n) => n.className === 'pc__branch').map((n) => n.textContent);
  assert.deepEqual(branchOf(dominoCard), ['Legendary · lasts this run'], 'no branch points trail the legendary');
  assert.deepEqual(card_texts(dominoCard), ['Domino']);
  // AST-X3 row 9: the legendary's painted emblem fills the icon slot at 1x and 2x.
  const emblem = dominoCard.all((n) => n.className === 'pc__emblem')[0];
  assert.ok(emblem, 'the legendary card shows its painted emblem');
  assert.match(emblem.src, /assets\/ui\/generated\/legendary-x3\/48\/domino\.webp$/);
  assert.match(emblem.srcset, /legendary-x3\/96\/domino\.webp 2x$/);
  assert.equal(shotCard.all((n) => n.className === 'pc__emblem').length, 0, 'ordinary cards keep their icon');
  view.destroy();
});

test('a legendary with no painted emblem keeps the spark icon', () => {
  const face = pilotCardFace(runState(), 'legendary_second_sun');
  assert.equal(face.emblem, null);
  for (const id of ['domino', 'graviton_heart', 'volatile_hulls', 'bumper_walls', 'chain_feeder', 'echo']) {
    assert.match(pilotCardFace(runState(), 'legendary_' + id).emblem.src2x, new RegExp('/96/' + id + '\\.webp$'), id);
  }
});

function card_texts(card) {
  return card.all((n) => n.className === 'pc__name').map((n) => n.textContent);
}
