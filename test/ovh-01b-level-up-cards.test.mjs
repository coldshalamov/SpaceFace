import { firstBreak } from './helpers/swarm-hand.mjs';
// OVH-01b — the Pilot Tree's cards. There is no jsdom in this repo, so the view runs on a small
// hand-written DOM that implements exactly what the view touches. The sim deals, the screen asks:
// every assertion about a choice is an assertion about the INTENT the screen puts on the bus.
import assert from 'node:assert/strict';
import test from 'node:test';
import { pumpUiFrame } from '../src/ui/uiFrameClock.js';

import { createGameState } from '../src/core/gameState.js';
import { createUiInput } from '../src/ui/input.js';
import { PILOT_REROLL_SCRAP, getPilotCard } from '../src/data/pilotTree.js';
import * as pilotCards from '../src/ui/pilotCards.js';
import {
  PILOT_CARD_INTENT,
  PILOT_CARDS_SCREEN_ID,
  PILOT_REROLL_INTENT,
  createPilotBreathController,
  createPilotCardsView,
  breathStop,
  pilotCardFace,
  pilotCardsScreen,
  readPilotHand,
} from '../src/ui/pilotCards.js';
import { PILOT_CARDS_CSS } from '../src/ui/pilotCardsCss.js';
import { survivalHud } from '../src/ui/survivalHud.js';

// --- the smallest DOM the view needs ---------------------------------------------------------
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
  get firstElementChild() { return this.children[0] || null; }
  remove() { this.parentNode?.removeChild(this); }
  appendChild(n) { n.parentNode?.removeChild(n); n.parentNode = this; this.children.push(n); return n; }
  removeChild(n) { this.children = this.children.filter((c) => c !== n); n.parentNode = null; return n; }
  replaceChildren() { for (const c of this.children) c.parentNode = null; this.children = []; }
  addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); }
  click() {
    if (this.attrs.disabled) return;
    for (const fn of this.listeners.click || []) fn({ target: this });
  }
  focus() { this.ownerDocument.activeElement = this; }
  all(pred, out = []) { for (const c of this.children) { if (pred(c)) out.push(c); c.all(pred, out); } return out; }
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
  const subs = {};
  return {
    events,
    emit(event, payload) { events.push({ event, payload }); for (const fn of subs[event] || []) fn(payload); },
    on(event, fn) { (subs[event] ||= []).push(fn); return () => { subs[event] = subs[event].filter((f) => f !== fn); }; },
    of(event) { return events.filter((e) => e.event === event).map((e) => e.payload); },
  };
}

// The document/window surface src/ui/input.js attaches to. Dispatch runs capture listeners
// before the bubble ones, exactly like a browser (the screen key trap is capture).
class FakeEventTarget {
  constructor() { this.listeners = new Map(); }
  addEventListener(type, fn, options = false) {
    if (!this.listeners.has(type)) this.listeners.set(type, []);
    this.listeners.get(type).push({ fn, capture: options === true || Boolean(options && options.capture) });
  }
  removeEventListener(type, fn, options = false) {
    const capture = options === true || Boolean(options && options.capture);
    const rows = this.listeners.get(type) || [];
    this.listeners.set(type, rows.filter((row) => row.fn !== fn || row.capture !== capture));
  }
  dispatch(type, event) {
    const rows = [...(this.listeners.get(type) || [])].sort((a, b) => Number(b.capture) - Number(a.capture));
    for (const row of rows) row.fn(event);
  }
}

function fakeEventDoc() {
  const doc = new FakeEventTarget();
  doc.create = () => null;
  doc.body = new FakeEl('body', doc);
  doc.head = new FakeEl('head', doc);
  doc.documentElement = new FakeEl('html', doc);
  doc.activeElement = doc.body;
  doc.getElementById = () => null;
  return doc;
}

function inputKeyEvent(k) {
  return {
    key: k, code: k, target: null, shiftKey: false, ctrlKey: false, altKey: false, metaKey: false,
    prevented: false,
    preventDefault() { this.prevented = true; },
    stopPropagation() {},
    stopImmediatePropagation() {},
  };
}

function runState({ cards = ['gunner_hollow_point', 'bruiser_billiards', 'evolution_orbital_saw'], banked = 1, credits = 400, points = { gunner: 5, bruiser: 3, rigger: 5 } } = {}) {
  const state = createGameState(47);
  state.mode = 'flight';
  state.ui.screenStack = [];
  state.run = {
    kind: 'survival', ruleset: 'swarm', phase: 'active', wave: 3, seed: 47, level: 4, credits,
    pilot: { nodes: [], points: { ...points }, banked, offer: cards ? { cards: [...cards], rerolls: 0 } : null },
  };
  return state;
}

function mountView(state, opts = {}) {
  const doc = fakeDoc();
  const bus = fakeBus();
  const host = doc.createElement('div');
  const closes = [];
  const clock = { t: 1000 };
  const view = createPilotCardsView({
    state, bus, host, doc, mode: opts.mode || 'screen', now: () => clock.t, onClose: (r) => closes.push(r),
  });
  return { doc, bus, host, view, closes, clock };
}

const key = (k) => ({ key: k, code: /^\d$/.test(k) ? `Digit${k}` : `Key${k.toUpperCase()}`, altKey: false, ctrlKey: false, metaKey: false });

test('the breath shows Kiln one bet with take/pass, answered by button and by B, and hides it once answered', () => {
  const state = runState();
  state.run.phase = 'draft';
  state.run.wave = 2;
  state.run.retireToken = 'kiln-breath-run';
  state.run.telemetry = { kilnOffer: { id: 'clean', forWave: 3 } };
  const { bus, view } = mountView(state);
  const strip = view.root.all((n) => n.dataset && n.dataset.kilnBet === 'strip')[0];
  const line = view.root.all((n) => n.dataset && n.dataset.kilnBet === 'line')[0];
  assert.equal(strip.hidden, false, 'the bet line is up in the breath');
  assert.equal(line.textContent, 'No hull hits next round. Double Scrap.');
  assert.equal(view.takeKilnBet(), true);
  assert.deepEqual(bus.of('swarm:eventVerdict'), [
    { eventId: 'kiln', wave: 3, runToken: 'kiln-breath-run', choice: 'clean' },
  ]);
  assert.equal(strip.hidden, true, 'the strip hides the instant the bet is answered');

  const state2 = runState();
  state2.run.phase = 'draft';
  state2.run.wave = 3;
  state2.run.retireToken = 'kiln-breath-run-2';
  state2.run.telemetry = { kilnOffer: { id: 'chain', forWave: 4 } };
  const second = mountView(state2);
  assert.equal(second.view.key(key('b')), true, 'B takes the bet from the keyboard');
  assert.deepEqual(second.bus.of('swarm:eventVerdict'), [
    { eventId: 'kiln', wave: 4, runToken: 'kiln-breath-run-2', choice: 'chain' },
  ]);
  assert.equal(second.view.takeKilnBet('pass'), false, 'a second answer to the same bet is refused');
});

test('every Kiln breath line fits the eight-word voice, boss line included', () => {
  for (const [id, forWave] of [['clean', 3], ['chain', 7], ['sigil', 5]]) {
    const line = pilotCards.kilnBreathLine({ id, forWave });
    assert.ok(line, `${id} has a breath line`);
    assert.ok(line.split(/\s+/).length <= 8, `"${line}" is eight words or fewer`);
    assert.match(line, /Double Scrap\.$/);
  }
  assert.equal(pilotCards.kilnBreathLine({ id: 'sigil', forWave: 5 }), 'Boss locked till dead. Double Scrap.');
  assert.equal(pilotCards.kilnBreathLine(null), '');
});

test('Kiln\'s bet never holds the card screen: with no hand left it closes and the bet is ignored', () => {
  // Ignoring the bet is the default and costs nothing (dir.first-ten-minutes 1:50), so an empty
  // breath keeps its fast way back in instead of waiting on a Take/Pass press.
  const state = runState({ cards: null, banked: 0 });
  state.run.phase = 'draft';
  state.run.wave = 11;
  state.run.retireToken = 'kiln-empty-breath';
  state.run.telemetry = { kilnOffer: { id: 'sigil', forWave: 12 } };
  const { bus, view, closes } = mountView(state);
  assert.equal(view.closed, true, 'no hand means no card screen, bet or not');
  assert.deepEqual(closes, ['done']);
  assert.deepEqual(bus.of('swarm:eventVerdict'), [], 'closing is not an answer: the bet simply lapses');
});

test('no Kiln line without a breath offer, and B then belongs to the flight keys again', () => {
  const state = runState(); // active phase: no offer can be standing
  const { bus, view } = mountView(state);
  const strip = view.root.all((n) => n.dataset && n.dataset.kilnBet === 'strip')[0];
  assert.equal(strip.hidden, true);
  assert.equal(view.key(key('b')), false);
  assert.deepEqual(bus.of('swarm:eventVerdict'), []);
});

test('FX-CARD-FACE prints only the strip, poster, rule, optional pair and foot on the real deal', t => {
  const { state } = firstBreak(t, { level: 5 });
  const { view } = mountView(state);
  const parts = el => el.children.map(child => child.className);
  assert.equal(view.cards.length, 3);
  for (const card of view.cards) {
    assert.deepEqual(parts(card), ['pc__plate']);
    const [plate] = card.children;
    assert.deepEqual(parts(plate), ['pc__top', 'pc__art', 'pc__body', 'pc__foot']);
    const [strip, art, body, foot] = plate.children;
    const face = pilotCardFace(state, card.dataset.nodeId);
    assert.deepEqual(parts(strip), ['pc__stamp', 'pc__branch', ...(face.rank ? ['pc__pips'] : [])]);
    assert.deepEqual(parts(art), ['pc__underprint', 'pc__poster']);
    assert.deepEqual(parts(body), ['pc__name', 'pc__text', ...(face.composes || face.bend || face.prospect ? ['pc__composes'] : [])]);
    const suffix = face.volley ? ['pc__volley'] : face.change ? ['pc__change'] : [];
    assert.deepEqual(parts(foot), ['pc__key', 'pc__take', ...suffix]);
    if (face.change && !face.volley) {
      assert.equal(foot.children[2].textContent, face.change);
      assert.ok(card.getAttribute('aria-label').includes(face.change.replace('→', 'to')));
    }
    if (face.rank) assert.ok(card.getAttribute('aria-label').includes(face.tag));
  }
});

test('cards render the offer\'s nodes in order, verbatim, with branch ink', () => {
  const state = runState();
  const { view } = mountView(state);
  const cards = view.root.all((n) => n.dataset.nodeId);
  assert.deepEqual(cards.map((c) => c.dataset.nodeId), ['gunner_hollow_point', 'bruiser_billiards', 'evolution_orbital_saw']);
  assert.deepEqual(cards.map((c) => c.dataset.index), ['0', '1', '2']);
  const texts = view.root.all((n) => n.className === 'pc__text').map((n) => n.textContent);
  assert.equal(texts[0], getPilotCard('gunner_hollow_point').text);
  assert.equal(texts[1], getPilotCard('bruiser_billiards').text);
  assert.deepEqual(view.root.all((n) => n.className === 'pc__name').map((n) => n.textContent),
    ['Hollow Point', 'Billiards', 'Orbital Saw']);
  const branch = view.root.all(n => n.className === 'pc__branch').map(n => n.textContent);
  assert.deepEqual(branch, ['Guns', 'Knockback', 'Evolution']);
  assert.ok(cards.every((c) => c.styleProps['--pc']));
  assert.equal(pilotCardFace(state, 'bruiser_billiards').branchLine, 'Knockback 3');
  // A capstone and an evolution wear their own frame.
  assert.equal(pilotCardFace(state, 'bruiser_newtons_cradle').frame, 'capstone');
  assert.equal(pilotCardFace(state, 'evolution_orbital_saw').frame, 'evolution');
  assert.equal(pilotCardFace(state, 'gunner_hollow_point').frame, 'standard');
});

test('a hand of one or two lays out; no hand, no breath', () => {
  for (const n of [1, 2]) {
    const state = runState({ cards: ['gunner_hollow_point', 'bruiser_billiards'].slice(0, n) });
    const { view } = mountView(state);
    assert.equal(view.cards.length, n);
    assert.equal(view.elements.hand.dataset.count, String(n));
    // a digit past the hand is still this screen's key, and sends no intent
    assert.equal(view.key(key('3')), true);
  }
  const none = runState({ cards: null });
  assert.equal(readPilotHand(none), null);
  const noBank = runState({ banked: 0 });
  assert.equal(readPilotHand(noBank), null, 'a hand with no banked pick is not shown');
  const { closes } = mountView(none);
  assert.deepEqual(closes, ['done']);
});

test('1/2/3 and a click ask the owner through run:pilotCardRequested; the view never deals', () => {
  const state = runState();
  const { view, bus } = mountView(state);
  assert.equal(view.key(key('2')), true);
  assert.deepEqual(bus.of(PILOT_CARD_INTENT), [{ index: 1 }]);
  // The answer is pending until the run changes: a second press does not double-send.
  assert.equal(view.key(key('1')), true);
  assert.equal(bus.of(PILOT_CARD_INTENT).length, 1);
  // The owner commits; the strike never holds the screen open.
  state.run.pilot.nodes.push('bruiser_billiards');
  state.run.pilot.banked = 0;
  state.run.pilot.offer = null;
  view.tick(1100);
  assert.equal(view.closed, true);

  const second = mountView(runState());
  second.view.cards[2].click();
  assert.deepEqual(second.bus.of(PILOT_CARD_INTENT), [{ index: 2 }]);
  // Source pin: the screen only ever speaks intents.
  assert.equal(second.bus.of('run:pilotCardChosen').length, 0);
});

test('a pick measures the intact hand, moves its prints and restores them on refusal', () => {
  const { view, doc, bus } = mountView(runState());
  const plates = view.cards.map(card => card.firstElementChild);
  const intact = () => view.cards.every((c, i) => c.firstElementChild === plates[i] && !c.dataset.chosen);
  for (const [i, card] of view.cards.entries()) {
    card.cloneNode = () => doc.createElement('button');
    card.getBoundingClientRect = () => {
      assert.ok(intact(), 'all three prints are seated during measurement');
      return { left: i * 202, top: 12, width: 200, height: 320 };
    };
    Object.defineProperty(card, 'currentCSSZoom', {
      get() { assert.ok(intact(), 'zoom is also read before any writes'); return 2; },
    });
  }
  assert.equal(view.choose(1), true);
  const layer = doc.body.firstElementChild;
  assert.equal(layer.children.length, 3);
  assert.equal(layer.inert, true);
  assert.deepEqual(layer.children.map(copy => copy.dataset.chosen), [undefined, '1', undefined]);
  assert.deepEqual(layer.children.map(copy => copy.style.left), ['0px', '101px', '202px']);
  assert.ok(layer.children.every((copy, i) => copy.firstElementChild === plates[i]));
  assert.ok(layer.children[1].textContent.includes('Taken'));
  bus.emit('run:pilotCardRejected', { reason: 'stale' });
  assert.equal(doc.body.children.length, 0);
  assert.ok(intact());
  view.destroy();
});

test('a Swarm pick prints the chosen poster ink once, from its button, only on acceptance', () => {
  for (const index of [0, 1, 2]) {
    const state = runState();
    const { view, doc, bus } = mountView(state);
    doc.defaultView = { innerWidth: 900, innerHeight: 600 };
    const card = view.cards[index];
    card.getBoundingClientRect = () => ({ left: index * 300, top: 100, width: 300, height: 400 });
    if (index === 0) card.click();
    else if (index === 1) view.key(key('2'));
    else { card.focus(); doc.activeElement.click(); } // shared pad accept
    assert.equal(bus.of(PILOT_CARD_INTENT)[0]?.index, index);
    assert.equal(doc.body.children.length, 0);
    bus.emit('run:pilotCardChosen', { nodeId: 'different-card' });
    assert.equal(doc.body.children.length, 0);
    bus.emit('run:pilotCardChosen', { nodeId: card.dataset.nodeId });
    state.run.pilot.banked = 0;
    state.run.pilot.offer = null;
    view.tick(1100);
    assert.equal(doc.body.children.length, 1);
    const ink = doc.body.firstElementChild;
    assert.equal(ink.inert, true);
    assert.equal(ink.getAttribute('aria-hidden'), 'true');
    assert.equal(ink.styleProps['--print'], card.styleProps['--pc-flood'] || card.styleProps['--pc']);
    assert.equal(ink.styleProps['--x'], (100 * (index * 300 + 150) / 900) + '%');
    assert.equal(ink.styleProps['--y'], '50%');
    view.destroy();
  }
});

test('an accepted worker hand prints on bank change while a refused pick stays quiet', () => {
  const state = runState({ banked: 2 });
  const { view, doc, bus } = mountView(state);
  doc.defaultView = { innerWidth: 900, innerHeight: 600 };
  view.cards[0].getBoundingClientRect = () => ({ left: 30, top: 75, width: 240, height: 450 });
  view.choose(0);
  bus.emit('run:pilotCardRejected', { reason: 'not_eligible' });
  assert.equal(doc.body.children.length, 0);
  view.choose(0);
  state.run.pilot.banked = 1;
  state.run.pilot.offer = { cards: ['gunner_drum', 'ghost_cloak'], rerolls: 0 };
  view.tick(1100);
  assert.equal(doc.body.firstElementChild.className, 'pc__ink');
  assert.equal(view.cards[0].dataset.nodeId, 'gunner_drum');
  assert.equal(view.choose(1), true);
  view.destroy();
});

test('the final strike survives a synchronous close without taking input', () => {
  const state = runState();
  const { view, doc, bus } = mountView(state);
  for (const card of view.cards) {
    card.getBoundingClientRect = () => ({ left: 10, top: 20, width: 300, height: 500 });
    card.cloneNode = () => Object.assign(doc.createElement('button'), { dataset: { ...card.dataset } });
  }
  bus.on(PILOT_CARD_INTENT, () => view.destroy());
  view.choose(1);
  const layer = doc.body.children[0];
  assert.equal(layer.inert, true);
  assert.equal(layer.children[1].dataset.chosen, '1');
  assert.equal(layer.children[1].firstElementChild.className, 'pc__plate');
});

test('a second banked pick shows the fresh hand in place and restarts the breath', () => {
  const state = runState({ banked: 2 });
  const { view, clock, closes, doc } = mountView(state);
  for (const card of view.cards) {
    card.getBoundingClientRect = () => ({ left: 0, top: 20, width: 300, height: 500 });
    card.cloneNode = () => doc.createElement('button');
  }
  view.key(key('1'));
  assert.equal(doc.body.firstElementChild.className, 'pc__exits');
  state.run.pilot.banked = 1;
  state.run.pilot.offer = null;
  view.tick(clock.t + 100);
  assert.equal(view.closed, false, 'an in-flight worker hand keeps the existing screen open');
  state.run.pilot.offer = { cards: ['gunner_drum', 'ghost_cloak'], rerolls: 0 };
  clock.t += 5000;
  view.tick(clock.t);
  assert.deepEqual(view.cards.map((c) => c.dataset.nodeId), ['gunner_drum', 'ghost_cloak']);
  assert.equal(doc.body.firstElementChild, null, 'the spent hand cannot cover the next offer');
  assert.equal(closes.length, 0, 'the fresh hand got a fresh breath');
  view.key(key('1'));
  assert.equal(view.elements.status.textContent, '');
});

test('the second banked hand gives the pad and Enter a focused card again; a focused Re-roll keeps focus', () => {
  const state = runState({ banked: 2 });
  const { view, clock, doc } = mountView(state);
  assert.equal(doc.activeElement, view.cards[0], 'the first hand focuses its first card');
  view.key(key('1'));
  state.run.pilot.banked = 1;
  state.run.pilot.offer = { cards: ['gunner_drum', 'ghost_cloak'], rerolls: 0 };
  clock.t += 300;
  view.tick(clock.t);
  assert.deepEqual(view.cards.map((c) => c.dataset.nodeId), ['gunner_drum', 'ghost_cloak']);
  assert.equal(doc.activeElement, view.cards[0],
    'the rebuilt hand re-seats focus on its first card instead of leaving the old, removed card focused');

  // A player who moved focus to Re-roll keeps it there when the re-dealt hand arrives.
  view.elements.reroll.focus();
  state.run.pilot.offer = { cards: ['gunner_hollow_point', 'ghost_cloak'], rerolls: 1 };
  clock.t += 100;
  view.tick(clock.t);
  assert.equal(doc.activeElement, view.elements.reroll, 'focus on Re-roll is not pulled into the hand');
});

test('re-roll shows its Scrap price and is disabled when the purse is short', () => {
  const short = runState({ credits: PILOT_REROLL_SCRAP - 1 });
  const a = mountView(short);
  assert.equal(a.view.elements.rerollPrice.textContent, `${PILOT_REROLL_SCRAP} Scrap`);
  assert.equal(a.view.elements.reroll.getAttribute('aria-disabled'), 'true');
  a.view.elements.reroll.click();
  assert.equal(a.bus.of(PILOT_REROLL_INTENT).length, 0, 'a short purse sends nothing');
  assert.match(a.view.elements.status.textContent, /needs 150 Scrap/);
  // SWARM-FIRST-RUN-1 — a reward screen never leads with a shortfall line: the purse reads the
  // balance; the shortfall only exists once the player presses the re-roll (status above).
  assert.equal(a.view.elements.purse.textContent, `${PILOT_REROLL_SCRAP - 1} Scrap`);

  const rich = runState({ credits: PILOT_REROLL_SCRAP });
  const b = mountView(rich);
  assert.equal(b.view.elements.reroll.getAttribute('aria-disabled'), 'false');
  assert.equal(b.view.key(key('r')), true);
  assert.deepEqual(b.bus.of(PILOT_REROLL_INTENT), [{}]);
});

test('the cards never close themselves: the player reads until a pick or Later', () => {
  // Director, 2026-11-20: "The level-up cards never auto-close" — a self-closing hand loses picks.
  for (const banked of [1, 3]) {
    const view = mountView(runState({ banked }));
    view.clock.t += 120000;
    assert.equal(view.view.tick(view.clock.t), true, `${banked} waiting pick(s) still up after two minutes`);
    assert.deepEqual(view.closes, []);
    assert.equal(view.view.elements.timer, undefined, 'there is no countdown');
  }
});

test('the breath stops over the room on a Swarm round with no shop, and over the shop at the Bench', () => {
  assert.equal(breathStop({ phase: 'draft', ruleset: 'swarm' }, []), true);
  assert.equal(breathStop({ phase: 'active', ruleset: 'swarm' }, []), false);
  assert.equal(breathStop({ phase: 'draft', ruleset: 'swarm' }, ['pause']), false);
  assert.equal(breathStop({ phase: 'draft', ruleset: 'scored' }, ['crucibleDraft']), true);
});

test('Esc and Later send the breath away and leave the pick banked', () => {
  const state = runState();
  const { view, closes, bus } = mountView(state);
  assert.equal(view.key(key('Escape')), true);
  assert.deepEqual(closes, ['later']);
  assert.equal(state.run.pilot.banked, 1);
  assert.equal(bus.of(PILOT_CARD_INTENT).length, 0);
});

test('reduced motion leaves the print on its button until the owner answers, then clears immediately', () => {
  const state = runState({ banked: 1 });
  const { view, doc, bus } = mountView(state);
  doc.documentElement.classList.add('sf-reduce-motion');
  const card = view.cards[1], original = card.firstElementChild;
  card.cloneNode = () => doc.createElement('button');
  card.getBoundingClientRect = () => ({ left: 60, top: 100, width: 330, height: 200 });
  card.click();
  assert.equal(doc.body.children.length, 0, 'no frozen print on top of the next fight');
  assert.equal(card.firstElementChild, original);
  assert.ok(card.textContent.includes('Taken'));
  bus.emit('run:pilotCardRejected', { reason: 'invalid_index' });
  assert.equal(card.firstElementChild, original);
  assert.equal(card.dataset.chosen, undefined);
  card.click();
  state.run.pilot.banked = 0;
  state.run.pilot.offer = null;
  view.tick();
  assert.equal(view.closed, true);
  assert.equal(doc.body.firstElementChild, null);
  view.destroy();
});

test('the next hand is live on frame one without letting a held key or a touch scroll spend it', () => {
  const state = runState({ banked: 2 });
  const { view, bus } = mountView(state);
  const old = view.cards[0];
  view.key(key('1'));
  state.run.pilot.banked = 1;
  state.run.pilot.offer = { cards: ['gunner_drum', 'ghost_cloak'], rerolls: 0 };
  view.tick();
  old.click();
  for (const k of ['1', 'Enter', ' ']) {
    assert.equal(view.key({ ...key(k), repeat: true }), true);
  }
  const card = view.cards[0];
  const point = (event, y) => card.listeners[event].forEach(f => f({
    pointerType: 'touch', pointerId: 7, clientX: 65, clientY: y, detail: 1,
  }));
  point('pointerdown', 60);
  point('pointerup', 92);
  point('click', 92);
  assert.deepEqual(bus.of(PILOT_CARD_INTENT), [{ index: 0 }]);
  point('pointerdown', 60);
  point('pointerup', 61);
  point('click', 61);
  assert.deepEqual(bus.of(PILOT_CARD_INTENT), [{ index: 0 }, { index: 0 }]);
  view.destroy();
});

test('reduced motion skips the deal and confirmation animations', () => {
  assert.match(PILOT_CARDS_CSS, /html:not\(\.sf-reduce-motion\)[^{}]*\{\s*animation:pc-lower/);
  assert.doesNotMatch(PILOT_CARDS_CSS, /prefers-reduced-motion/);
});

test('the cards screen is not locked: Esc through the real input route dismisses and banks the pick', () => {
  assert.equal(pilotCardsScreen.id, PILOT_CARDS_SCREEN_ID);
  assert.notEqual(pilotCardsScreen.data.locked, true, 'a locked screen never reaches onEscape');
  assert.equal(typeof pilotCardsScreen.onEscape, 'function');
  const state = runState();
  const doc = fakeDoc();
  const bus = fakeBus();
  const root = doc.createElement('div');
  pilotCardsScreen.mount(root, { state, bus });
  // A French number row types an accent until Shift is held; the third key is still the third card.
  assert.equal(pilotCardsScreen.onKey({ ...key('3'), key: '"' }), true);
  assert.deepEqual(bus.of(PILOT_CARD_INTENT), [{ index: 2 }]);
  assert.equal(pilotCardsScreen.onKey(key('x')), false);
  assert.equal(pilotCardsScreen.onKey({ ...key('2'), code: 'Numpad2', key: 'ArrowDown' }), false,
    'with Num Lock off the pad 2 is an arrow, not a pick');
  pilotCardsScreen.onPadButton('x', { pressed: true });
  assert.equal(bus.of(PILOT_REROLL_INTENT).length, 0, 'a pick is pending, so the pad re-roll waits');
  assert.equal(pilotCardsScreen.onEscape(), true);
  assert.equal(bus.of('ui:closeScreen').length, 0, 'Escape waits for an in-flight pick');
  bus.emit('run:pilotCardRejected', { index: 2, reason: 'not_eligible' });

  // The real modal route, in src/ui/input.js order: a modal is open, Escape is intercepted
  // before onKey, and an unlocked screen's onEscape gets first refusal (line 562-577).
  const priorDocument = globalThis.document;
  const priorWindow = globalThis.window;
  const inputDoc = fakeEventDoc();
  const inputWindow = new FakeEventTarget();
  globalThis.document = inputDoc;
  globalThis.window = inputWindow;
  let popped = 0;
  const manager = {
    isOpen: () => true,
    locked: () => false,
    top: () => PILOT_CARDS_SCREEN_ID,
    getActiveScreenDef: () => pilotCardsScreen,
    popScreen: () => { popped += 1; },
    hasScreen: () => true,
    pushScreen: () => {},
  };
  let input;
  try {
    input = createUiInput({ state, bus }, manager);
    const ev = inputKeyEvent('Escape');
    inputDoc.dispatch('keydown', ev);
    assert.equal(ev.prevented, true, 'Escape is owned, not passed to flight');
    assert.deepEqual(bus.of('ui:closeScreen'), [{ id: PILOT_CARDS_SCREEN_ID }]);
    assert.equal(popped, 0, 'the screen dismissed itself; the manager did not pop it out from under the pick');
    assert.equal(state.run.pilot.banked, 1, 'Later leaves the pick banked');
  } finally {
    if (input) input.dispose();
    pilotCardsScreen.dispose();
    globalThis.document = priorDocument;
    globalThis.window = priorWindow;
  }
});

test('the round-end breath is pushed over the draft once, never while a hand is absent', () => {
  const state = runState();
  const bus = fakeBus();
  const doc = fakeDoc();
  const ctl = createPilotBreathController({ state, bus, doc });
  ctl.tick(state);
  assert.equal(bus.of('ui:pushScreen').length, 0, 'mid-fight: nothing pushed');
  state.run.phase = 'draft';
  state.ui.screenStack = ['crucibleDraft'];
  ctl.tick(state);
  assert.deepEqual(bus.of('ui:pushScreen'), [{ id: PILOT_CARDS_SCREEN_ID }]);
  ctl.tick(state);
  state.ui.screenStack = ['crucibleDraft', PILOT_CARDS_SCREEN_ID];
  ctl.tick(state);
  assert.equal(bus.of('ui:pushScreen').length, 1, 'once per draft');
  // Dismissed: the screen pops; the same draft is not re-pushed.
  state.ui.screenStack = ['crucibleDraft'];
  ctl.tick(state);
  assert.equal(bus.of('ui:pushScreen').length, 1);
  state.ui.screenStack = ['pause'];
  ctl.tick(state);
  state.ui.screenStack = ['crucibleDraft'];
  ctl.tick(state);
  assert.equal(bus.of('ui:pushScreen').length, 1, 'returning to the same draft cannot reopen a dismissed hand');
  // A new round's draft gets its own breath.
  state.ui.screenStack = [];
  ctl.tick(state);
  state.run.wave = 4;
  state.ui.screenStack = ['crucibleDraft'];
  ctl.tick(state);
  assert.equal(bus.of('ui:pushScreen').length, 2);
  ctl.destroy();

  const empty = runState({ cards: null });
  empty.run.phase = 'draft';
  empty.ui.screenStack = ['crucibleDraft'];
  const bus2 = fakeBus();
  createPilotBreathController({ state: empty, bus: bus2, doc }).tick(empty);
  assert.equal(bus2.of('ui:pushScreen').length, 0, 'no hand, no breath');
});

test('the breath rises over a PAUSED draft: no HUD tick needed, once per draft', async () => {
  // A played round found it: the run HUD ticks with the simulation, and the draft pauses the
  // simulation, so the tick never saw the draft go up. The draft's own events must carry it.
  const state = runState();
  const bus = fakeBus();
  const ctl = createPilotBreathController({ state, bus, doc: fakeDoc() });
  ctl.tick(state); // the fight's last tick, before the pause
  bus.emit('run:draftOffered', { wave: state.run.wave });
  state.run.phase = 'draft';
  state.ui.screenStack = ['crucibleDraft']; // the screen manager lands the draft a moment later
  bus.emit('ui:pushScreen', { id: 'crucibleDraft' });
  // No sim ticks: the game is paused. The presentation frame still runs (the UI frame clock).
  for (let i = 0; i < 12; i++) pumpUiFrame();
  const cardPushes = () => bus.of('ui:pushScreen').filter((p) => p && p.id === PILOT_CARDS_SCREEN_ID);
  assert.equal(cardPushes().length, 1, 'the cards are pushed over the paused draft');
  state.ui.screenStack = ['crucibleDraft', PILOT_CARDS_SCREEN_ID];
  bus.emit('run:draftOffered', { wave: state.run.wave }); // a re-offer inside the same draft
  for (let i = 0; i < 12; i++) pumpUiFrame();
  assert.equal(cardPushes().length, 1, 'still once per draft');
  ctl.destroy();
});

test('a legacy pilotPickAtOnce setting never raises cards over the fight (the path is deleted)', () => {
  // fh2-feel-swarm-curve-05 deleted the over-the-fight overlay, its slow clock and its setting.
  // An old profile still carrying pilotPickAtOnce=true must change nothing mid-fight: no cards,
  // no capture keys, no slowed clock. The hand waits for the round's end breath instead.
  assert.equal(pilotCards.pilotPickAtOnceOn, undefined, 'the setting read is gone');
  assert.equal(pilotCards.PILOT_PICK_TIME_SCALE, undefined, 'the slow-clock scale is gone');
  const state = runState();
  state.settings.gameplay.pilotPickAtOnce = true;
  const bus = fakeBus();
  const doc = fakeDoc();
  const ctl = createPilotBreathController({ state, bus, doc });
  ctl.tick(state);
  assert.equal(bus.of('ui:pushScreen').length, 0, 'mid-fight: nothing is pushed over the fight');
  assert.equal(doc.body.children.length, 0, 'no overlay DOM is mounted');
  assert.equal((doc.listeners.keydown || []).length, 0, 'no capture key handler is installed');
  assert.notEqual(state.timeScale, 0.15, 'the presented clock is never slowed for a pick');
  // A victory run raises no breath either, draft-shaped stack or not.
  state.run.phase = 'victory';
  state.ui.screenStack = ['crucibleDraft'];
  ctl.tick(state);
  assert.equal(bus.of('ui:pushScreen').length, 0, 'a victory run raises no breath over the draft');
  ctl.destroy();
});

test('a re-shown breath resets its deadline instead of closing on the first frame', () => {
  const realNow = Date.now;
  let now = 100000;
  Date.now = () => now;
  const state = runState({ banked: 2 });
  const bus = fakeBus();
  const doc = fakeDoc();
  const root = doc.createElement('div');
  try {
    pilotCardsScreen.mount(root, { state, bus });
    pilotCardsScreen.onShow({ state, bus });
    // Hidden by an external stack pop, never through view.close(): the hand is still banked.
    now += 5900;
    pilotCardsScreen.onShow({ state, bus });
    now += 200;
    pilotCardsScreen.onShow({ state, bus });
    assert.equal(bus.of('ui:closeScreen').length, 0, 'the re-shown hand is still open');
  } finally {
    Date.now = realNow;
    pilotCardsScreen.dispose();
  }
});

test('level-up: the corner reads the new level, the bar flashes once, a chime plays, nothing pauses', () => {
  const state = runState();
  state.simTime = 10;
  const bus = fakeBus();
  survivalHud.init({ state, bus });
  bus.emit('run:levelUp', { level: 5, previousLevel: 4, xp: 500, banked: 1 });
  assert.equal(survivalHud._earn, null);
  assert.equal(survivalHud._levelRideLevel, 5);
  assert.ok(survivalHud._xpFlashUntil > 10 && survivalHud._xpFlashUntil < survivalHud._levelRideUntil);
  // The chime is the promotion chord, not the menu confirm click (a level-up is a reward).
  assert.ok(bus.of('audio:cue').some((c) => c.id === 'sfx_promotion_chord'));
  assert.equal(state.timeScale, 1, 'a level-up never touches the clock');
  assert.equal(bus.of('ui:pushScreen').length, 0);
  survivalHud.destroy();
});
