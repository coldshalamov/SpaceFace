// fh2-feel-swarm-curve-05 — the hand card face: rank pips read the card's own cap (Wide Mind stops
// below the rest, and a deeper ladder later needs no screen change), the delta line is the NEXT
// rank's, a composes line names the partner already held, and a legendary wears the rare frame.
// The view runs on the same small hand-written DOM as ovh-01b (no jsdom in this repo).
import assert from 'node:assert/strict';
import test from 'node:test';

import { createGameState } from '../src/core/gameState.js';
import { swarmReelRateScale } from '../src/systems/runModifierReads.js';
import { getPilotCard } from '../src/data/pilotTree.js';
import { swarmRankCardIds } from '../src/data/swarmRanks.js';
import { createPilotCardsView, pilotCardFace, readPilotHand } from '../src/ui/pilotCards.js';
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
  // Wide Mind stops below the shared cap; every ranked card reads its own maxRank. Nothing
  // on the face hard-codes a number, so a cap change changes no screen code.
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
  assert.deepEqual(bounce.rank, { held: 0, max: 3 }, 'Bounce ladder is three (dir.card-set.md Part A)');
  assert.match(bounce.text, /bounce once/, 'Bounce delta is rank 1');
  assert.deepEqual(bounce.composes, { id: 'gunner_plus_shot', pair: 'RICOCHET', name: '+1 Shot', line: 'Banks split and Shot II adds bounces off ships.' });
  const shot2 = pilotCardFace(runState({ nodes: ['gunner_bounce'] }), 'gunner_plus_shot');
  assert.equal(shot2.composes.line, bounce.composes.line, 'the pair reads the same from the other card');
  // Pierce composes with held Shot since 19d37e6979 ("buckle hulls with Lance Wall"): the pair is real.
  assert.deepEqual(pilotCardFace(held, 'gunner_pierce').composes, { id: 'gunner_plus_shot', pair: 'LANCE WALL', name: '+1 Shot', line: 'Two bolts through one ship break its back.' }, 'Shot + Pierce name LANCE WALL');

  assert.ok(PILOT_CARDS_CSS.includes('[data-frame="legendary"]'));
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
    assert.match(face.text, /shove nearby ships apart/);
  }
  assert.equal(pilotCardFace(runState(), 'legendary_no_such_room'), null, 'an unknown id deals no face');
});

test('the hand prices the next shot against the active gun and refreshes on an in-place refit', () => {
  const state = runState({ cards: ['gunner_plus_shot', 'gunner_bounce', 'gunner_pierce'] });
  const fittings = ['wpn_bank_stream_m'];
  state.player.ownedShips = [{ fittings: ['wpn_pulse_laser_s'] }, { fittings }];
  state.player.activeShipIndex = 1;
  const first = readPilotHand(state);
  assert.equal(first.faces[1].change, 'Bounces 1 → 2');
  assert.doesNotMatch(first.faces[1].text, /bounce once/);
  state.run.credits += 10;
  const same = readPilotHand(state, first);
  assert.equal(same.faces, first.faces, 'wallet-only changes do not recompile the guns');
  assert.equal(same.credits, first.credits + 10);
  fittings[0] = 'wpn_disc_launcher_m';
  const capped = readPilotHand(state, same);
  assert.match(capped.faces[1].text, /bounce limit/);
  assert.equal(capped.faces[1].change, 'Bounces 3 → 3');
  fittings[0] = 'wpn_railgun_m';
  const rail = readPilotHand(state, capped);
  assert.equal(rail.faces[2].change, 'Passes 2 → 3');
  assert.doesNotMatch(rail.faces[2].text, /burst/, 'native pierce is not the third card perk');
  fittings[0] = 'wpn_plasma_cone_s';
  assert.equal(readPilotHand(state, rail).faces[0].volley, null, 'a fixed fan does not add another bolt');
  assert.deepEqual(state.run.pilot.nodes, [], 'no preview grants a rank');
});

test('the hand shows the cumulative winch and Rapid Fire gain next to Take', () => {
  const cards = ['rigger_long_reel_rank', 'gunner_rapid_fire', 'gunner_pierce'];
  const state = runState({ cards, nodes: [cards[0], cards[0], cards[1]] });
  const doc = fakeDoc();
  const view = createPilotCardsView({ state, bus: fakeBus(), host: doc.createElement('div'), doc });
  try {
    const change = card => card.all(n => n.className === 'pc__change')[0].textContent;
    assert.equal(swarmReelRateScale(state), 1.5);
    assert.equal(change(view.cards[0]), 'Winch 150% → 175%');
    assert.equal(change(view.cards[1]), 'Output 112% → 124%');
    assert.match(view.cards[0].getAttribute('aria-label'), /Winch 150% to 175%/);
    state.run.pilot.nodes.push(cards[0]);
    assert.equal(swarmReelRateScale(state), 1.75);
  } finally { view.destroy(); }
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
  assert.equal(pipsOf(bounceCard).children.length, 3, 'Bounce pips read its cap of 3');
  assert.equal(pipsOf(bounceCard).dataset.rank, '2/3');
  assert.equal(pipsOf(dominoCard), undefined, 'a legendary prints no pips');
  for (const card of view.cards) {
    const stamp = card.all(n => n.className === 'pc__stamp')[0];
    assert.ok(stamp.innerHTML.includes('<svg'), 'the branch has a printed mark');
    assert.equal(stamp.getAttribute('aria-hidden'), 'true');
  }
  assert.deepEqual(shotCard.all(n => n.className === 'pc__bank').map(n => n.children.length), [2, 3],
    'the Shot card shows both the live and the next volley');
  assert.equal(bounceCard.all(n => n.className === 'pc__bank').length, 0);
  assert.equal(bounceCard.all(n => n.className === 'pc__pair')[0].textContent, 'RICOCHET');

  const composesOf = (card) => card.all((n) => n.className === 'pc__composes').map((n) => n.textContent);
  assert.deepEqual(composesOf(shotCard), ['RICOCHET WALL with Bounce: At Shot II, bolts bounce off ships.'],
    'a second Shot adds ship bounces immediately');
  assert.deepEqual(composesOf(bounceCard), ['RICOCHET with +1 Shot: Banks split and Shot II adds bounces off ships.'],
    'a second Bounce still has only Shot I');
  assert.deepEqual(composesOf(dominoCard), [], 'a legendary has no partner line');
  assert.match(shotCard.getAttribute('aria-label'), /RICOCHET WALL with Bounce: At Shot II, bolts bounce off ships\./);
  assert.match(bounceCard.getAttribute('aria-label'), /RICOCHET with \+1 Shot: Banks split and Shot II adds bounces off ships\./);

  const branchOf = (card) => card.all((n) => n.className === 'pc__branch').map((n) => n.textContent);
  assert.deepEqual(branchOf(dominoCard), ['Legendary'], 'no branch points trail the legendary');
  assert.deepEqual(card_texts(dominoCard), ['Domino']);
  const print = dominoCard.all(n => n.className === 'pc__poster')[0];
  assert.match(print.src, /card-posters\/legendary_domino\.webp$/);
  view.destroy();
});

function card_texts(card) {
  return card.all((n) => n.className === 'pc__name').map((n) => n.textContent);
}
