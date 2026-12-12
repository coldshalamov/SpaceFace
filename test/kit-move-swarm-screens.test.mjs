// fh2-d-layout-kit-move-swarm-screens: the level-up hand (pilotCards), Run Over's sheet
// (gameOver) and the Crucible results sheet are built from the kit. Each row below drives the
// REAL mount over a REAL GameState (never hand-set DOM) and asserts the kit layout roots the
// rebuild puts on the ordinary route — a stack breath with a grid hand and a row footer, a
// stack stage with row heroes and row verbs, a stack results sheet with stack ladders — and
// that the live producer still fires through them (a card pick, the recovery intent). The
// check script's swarm roster is asserted here so dropping a row fails a test, not just a run.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { createGameState } from '../src/core/gameState.js';
import { createPilotCardsView, PILOT_CARD_INTENT, HELD_RANKS_CSS } from '../src/ui/pilotCards.js';
import { PILOT_CARDS_CSS } from '../src/ui/pilotCardsCss.js';
import { gameOverScreen } from '../src/ui/screens/gameOver.js';
import { renderResultsSheet, resultsSheetModel } from '../src/ui/screens/resultsSheet.js';
import { installDom } from './helpers/mini-dom.mjs';
import { AUTOMATABLE_SURFACES } from '../scripts/ui-grammar-surfaces.mjs';

function bus(recorder) {
  return { emit: (name, payload) => recorder.push({ name, payload }), on: () => () => {} };
}

/** The mini DOM has no replaceChildren and its append() takes no raw strings; the live mounts
 *  use both the way pause's test shims the first. A string kid becomes a text span, which is
 *  what the pilot test's own fake DOM accumulates into the node's text. */
function shimReplaceChildren(doc) {
  const make = doc.createElement.bind(doc);
  doc.createElement = (tag) => {
    const node = make(tag);
    if (typeof node.replaceChildren !== 'function') {
      node.replaceChildren = (...kids) => { node.innerHTML = ''; for (const k of kids) node.appendChild(k); };
    }
    const append = node.append.bind(node);
    node.append = (...kids) => {
      for (const kid of kids) {
        if (typeof kid === 'string') { const span = make('span'); span.textContent = kid; node.appendChild(span); }
        else append(kid);
      }
    };
    return node;
  };
}

test('the level-up hand mounts on kit roots: stack breath, grid hand, row footer', (t) => {
  const dom = installDom();
  t.after(() => dom.restore());
  const doc = dom.document;
  shimReplaceChildren(doc);
  const state = createGameState(47);
  state.mode = 'flight';
  state.ui.screenStack = [];
  state.run = {
    kind: 'survival', ruleset: 'swarm', phase: 'active', wave: 3, seed: 47, level: 4, credits: 400,
    pilot: {
      nodes: [], points: { gunner: 5, bruiser: 3, rigger: 5 }, banked: 1,
      offer: { cards: ['gunner_hollow_point', 'bruiser_billiards', 'evolution_orbital_saw'], rerolls: 0 },
    },
  };
  const events = [];
  const host = doc.createElement('div');
  doc.body.appendChild(host);
  const view = createPilotCardsView({ state, bus: bus(events), host, doc, now: () => 1000, onClose: () => {} });

  assert.equal(view.root.getAttribute('data-k-layout'), 'stack', 'the breath root is a kit stack');
  assert.ok(view.root.classList.contains('pc'), 'the card-face classes stay on the stack root');
  const hand = view.elements.hand;
  assert.equal(hand.getAttribute('data-k-layout'), 'grid', 'the hand is a kit grid that wraps to one column on a phone');
  assert.equal(view.cards.length, 3, 'the dealt hand mounts through the live producer');
  const bar = view.elements.reroll.parentNode;
  assert.equal(bar.getAttribute('data-k-layout'), 'row', 'the footer bar is a kit row that wraps');
  const head = view.root.querySelector('.pc__head');
  assert.ok(head, 'the head mounts inside the stack');
  assert.equal(head.getAttribute('data-k-layout'), 'stack', 'the head is a kit stack');
  // The pick still asks the run owner through the kit layout.
  view.choose(1);
  assert.deepEqual(events.filter((e) => e.name === PILOT_CARD_INTENT).map((e) => e.payload), [{ index: 1 }]);
});

test("Run Over's stage, hero row and verb row are kit roots over a real defeat receipt", (t) => {
  const dom = installDom();
  t.after(() => dom.restore());
  const doc = dom.document;
  shimReplaceChildren(doc);
  const state = createGameState(4242);
  state.combat.lastPlayerDefeat = {
    cause: 'ship:pirate_raider', killerName: 'Corsair Raider',
    recovery: {
      stationId: 'station_helios', stationName: 'Helios Station', costCr: 500,
      cargoLostQty: 4, coverageNote: 'Starter recovery',
    },
  };
  const events = [];
  const ctx = {
    state, bus: bus(events),
    registry: { get: () => null },
    screenManager: { pushScreen() {}, popScreen() {}, closeAll() {} },
    helpers: {},
  };
  const root = doc.createElement('div');
  doc.body.appendChild(root);
  gameOverScreen.mount(root, ctx);

  const stage = root.querySelector('.k-stage');
  assert.ok(stage, 'the stage exists');
  assert.equal(stage.getAttribute('data-k-layout'), 'stack', 'the stage is a kit stack');
  assert.notEqual(stage.getAttribute('data-k-scroll'), null, 'the stage is the one scrolling stack, so hero cards keep natural height on a phone');
  const heroes = root.querySelector('.sf-go-grid');
  assert.ok(heroes, 'the hero row exists');
  assert.equal(heroes.getAttribute('data-k-layout'), 'row', 'the hero blocks sit in a kit row that wraps');
  assert.ok(heroes.querySelectorAll('.k-hero').length >= 3, 'dock, cost and cargo heroes mount');
  const footList = root.querySelector('.sf-go-foot .k-words');
  assert.ok(footList, 'the verb row exists');
  assert.equal(footList.getAttribute('data-k-layout'), 'row', 'the verbs sit in a kit row that wraps');
  const retry = [...root.querySelectorAll('button')]
    .find((b) => String(b.textContent || '').includes('Continue from the recovery dock'));
  assert.ok(retry, 'the recovery verb mounts through the live route');
  retry.click();
  assert.ok(events.some((e) => e.name === 'player:recoveryRequested'), 'the recovery intent still emits');
});

test('the results sheet is a kit stack with a stack ladder per reading', (t) => {
  const dom = installDom();
  t.after(() => dom.restore());
  const doc = dom.document;
  const model = resultsSheetModel({
    result: {
      arenaId: 'helios_core',
      stuntRoundRows: [['Sling', '40'], ['Ricochet', '90']],
    },
    overconfidenceStreak: 2,
  });
  const root = renderResultsSheet(model);
  doc.body.appendChild(root);

  assert.equal(root.getAttribute('data-k-layout'), 'stack', 'the sheet root is a kit stack');
  assert.ok(root.classList.contains('sf-crres__sheet'), 'the sheet classes stay on the stack root');
  const ladder = root.querySelector('.sf-crres__ladder');
  assert.ok(ladder, 'the stunt ladder groups caption and rows in one block');
  assert.equal(ladder.getAttribute('data-k-layout'), 'stack', 'the ladder is a kit stack');
  assert.equal(ladder.querySelectorAll('.k-row').length, 2, 'both stunt rows mount inside the ladder stack');
  assert.match(root.textContent, /Sling/);
  assert.match(root.textContent, /Overconfidence: 2 runs/);
});

test('the kit check folds the swarm screens in by name', () => {
  const driver = readFileSync(new URL('../scripts/check-ui-layout.mjs', import.meta.url), 'utf8');
  assert.match(driver, /KIT_MOVE_SWARM_SCREENS = \['game-over', 'crucible-results', 'pilot-cards'\]/);
  // The spill pass runs over the union of both kit-move rosters, swarm screens included.
  assert.match(driver, /KIT_OVERFLOW_SCREENS = \[\.\.\.KIT_MOVE_SCREENS, \.\.\.KIT_MOVE_SWARM_SCREENS\]/);
  assert.match(driver, /KIT_OVERFLOW_SCREENS\.includes\(surface\.id\)/);
  for (const id of ['game-over', 'crucible-results', 'pilot-cards']) {
    assert.ok(AUTOMATABLE_SURFACES.some((s) => s.id === id), `${id} stays an automatable kit-check row`);
  }
});

test('the pilot hand sheet carries no hand-set sizes and its lines cannot shrink away', () => {
  // The named hand-set sizes are gone: the hand measure derives from the kit grid token
  // and the touch floors from the kit touch-target token.
  assert.doesNotMatch(PILOT_CARDS_CSS, /1090px|348px|428px|680px|min-height:\s*56px|min-height:\s*44px/);
  assert.match(PILOT_CARDS_CSS, /max-width:min\(100%, calc\(var\(--k-grid-min\) \* 3/);
  assert.match(PILOT_CARDS_CSS, /min-height:var\(--k-touch\)/);
  // Champion preview, held strip and status are flex:none stack children: at phone
  // height the hand scrolls, those lines keep every word.
  assert.match(PILOT_CARDS_CSS, /\.pc > \.pc__champion-preview, \.pc > \.sf-held-ranks, \.pc > \.pc__status \{ flex:none; \}/);
  assert.match(HELD_RANKS_CSS, /\.pc__champion-preview \{ flex:none;/);
});
