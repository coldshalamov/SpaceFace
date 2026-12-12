// The funded Bench leads with three usable picks. Browse all keeps the rest of the stock.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { offerDraft } from '../src/data/survivalDraft.js';
import { runSession } from '../src/systems/runSession.js';
import { ships } from '../src/systems/ships.js';
import { economy } from '../src/systems/economy.js';
import { survivalDraft } from '../src/systems/survivalDraft.js';
import { TECH_NODES } from '../src/data/tech.js';
import { crucibleDraftScreen } from '../src/ui/screens/crucibleDraft.js';
import { fakeDom, findAll } from './helpers/fake-dom.mjs';

const SEED = 7;
const ARENA = 'helios_core';

function boot({ seed = SEED, hullId = 'ship_hornet' } = {}) {
  const state = createGameState(seed);
  const raw = createBus();
  const emitted = [];
  const bus = {
    on: raw.on.bind(raw),
    off: raw.off.bind(raw),
    once: raw.once.bind(raw),
    emit(event, payload) {
      emitted.push({ event, payload });
      raw.emit(event, payload);
    },
  };
  const registry = {
    get(name) {
      if (name === 'ships') return ships;
      if (name === 'economy') return economy;
      if (name === 'survivalDraft') return survivalDraft;
      return null;
    },
  };
  const ctx = { state, bus, helpers: {}, registry };
  economy.init(ctx);
  ships.init(ctx);
  if (economy.newGame) economy.newGame();
  if (ships.newGame) ships.newGame();
  runSession.init(ctx);
  survivalDraft.init(ctx);
  state.player.researchPoints += TECH_NODES.reduce((s, n) => s + ((n.cost && n.cost.rp) || 0), 0) + 1000;
  const cost = TECH_NODES.reduce((s, n) => s + ((n.cost && n.cost.credits) || 0), 0);
  if (cost > 0) economy.grantCredits(cost, 'test:tech');
  for (let pass = 0; pass < TECH_NODES.length + 1; pass++) {
    let progressed = false;
    for (const node of TECH_NODES) {
      if (!state.player.researchedNodes.includes(node.id) && ships.unlockTech(node.id)) progressed = true;
    }
    if (!progressed) break;
  }
  ships.buyShip({ defId: hullId, setActive: true, grant: true });
  return { state, bus, emitted, ctx, registry };
}

// Tests follow d4db73990f: one menu per run, the Bench every tenth round (04_SWARM.md §2).
function enterSwarmDraft(harness, wave = 10) {
  harness.bus.emit('run:beginRequested', { kind: 'survival', ruleset: 'swarm', seed: SEED, arenaId: ARENA });
  let from = 'loadout';
  for (const next of ['arena_intro', 'wave_intro', 'active', 'cleanup']) {
    harness.bus.emit('run:transitionRequested', { expectedPhase: from, nextPhase: next, reason: 't', tick: 0 });
    from = next;
  }
  harness.state.run.wave = wave;
  harness.bus.emit('run:transitionRequested', { expectedPhase: 'cleanup', nextPhase: 'draft', reason: 't', tick: 0 });
  return harness.state.run;
}

function fundRun(harness, credits) {
  harness.bus.emit('run:awardRequested', { credits, reason: 'test:chip' });
}

const swarmArgs = {
  seed: SEED, wave: 2, pickCount: 0, rerollCount: 0, count: 8,
  hullId: 'ship_hornet', fittings: [null, null, null], ruleset: 'swarm',
};

test('pool authored deals only written cards; the plain draw is unchanged', () => {
  const authored = offerDraft({ ...swarmArgs, pool: 'authored' });
  assert.equal(authored.ok, true);
  assert.ok(authored.offers.length > 0);
  for (const offer of authored.offers) {
    assert.equal(offer.catalog, false, `${offer.id} is an authored card, not a catalog row`);
  }
  const shelf = offerDraft(swarmArgs);
  assert.ok(shelf.offers.some((offer) => offer.catalog === true), 'the shelf still stocks catalog rows');
  // `count` bounds the DRAW, not the pool: authored keeps every legal row it can offer.
  assert.ok(authored.eligibleCount < shelf.eligibleCount, 'the authored pool is the smaller one');
});

test('a funded Swarm Bench leads with three usable offers', () => {
  const harness = boot();
  enterSwarmDraft(harness, 10);
  fundRun(harness, 10000);
  const offers = survivalDraft.currentOffers();
  const dealt = offers.filter((offer) => offer.dealt === true);
  assert.equal(dealt.length, 3, 'exactly the dealt three carry the mark');
  assert.deepEqual(offers.slice(0, 3).map((o) => o.id), dealt.map((o) => o.id), 'dealt leads');
  for (const offer of dealt) assert.equal(offer.available, true, 'each recommendation is usable');
  const shelfIds = new Set(offers.slice(3).map((o) => o.id));
  for (const offer of dealt) assert.ok(!shelfIds.has(offer.id), `${offer.id} does not repeat on the shelf`);
  assert.ok(offers.length > 3, 'the shelf is still stocked');
});

test('a retired reroll changes neither the dealt three nor any stock', () => {
  const harness = boot();
  enterSwarmDraft(harness, 10);
  fundRun(harness, 10000);
  harness.state.run.telemetry.hangar = { bounty: 0, ranks: { rerolls: 2 }, settledKeys: [], ownedHulls: [], rerollsUsed: 0 };
  const before = survivalDraft.currentOffers();
  assert.equal(before.filter(o => o.dealt).length, 3);
  assert.equal(survivalDraft.rerollState().available, false);
  harness.bus.emit('run:draftRerollRequested', {});
  assert.deepEqual(survivalDraft.currentOffers(), before);
  assert.equal(survivalDraft.rerollCount(), 0);
});

test('the armory screen shows dealt cards and keeps the shelf behind Browse all', () => {
  const savedDocument = globalThis.document;
  const doc = fakeDom();
  globalThis.document = doc;
  try {
    const root = doc._make('div');
    const emitted = [];
    const mkOffer = (id, extra = {}) => ({
      id, name: `Card ${id}`, price: 10, available: true, purchased: false,
      defId: 'wpn_autocannon_s', kind: 'weapon', verb: 'Ram', blurb: 'A blunt idea, plainly told.',
      ...extra,
    });
    const offers = [
      mkOffer('d1', { dealt: true }), mkOffer('d2', { dealt: true }), mkOffer('d3', { dealt: true }),
      mkOffer('s1'), mkOffer('s2'),
    ];
    const owner = {
      currentOffers: () => offers,
      currentWave: () => 3,
      lastNotice: () => null,
      rerollState: () => null,
      recommendedOffers: () => [],
    };
    const ctx = {
      state: { run: { phase: 'draft', ruleset: 'swarm', credits: 80, wave: 3 }, player: { ownedShips: [] } },
      registry: { get: (n) => (n === 'survivalDraft' ? owner : null) },
      screenManager: { top: () => 'crucibleDraft' },
      bus: {
        emit(name, payload) { emitted.push([name, payload]); },
        on() { return () => {}; },
        off() {},
      },
    };
    const screen = Object.create(crucibleDraftScreen);
    screen.mount(root, ctx);

    const dealtEl = screen._dealt;
    // fakeDom's innerHTML is a plain property — emulate the real DOM's clear before re-renders.
    const repaint = () => { dealtEl.children.length = 0; screen._cards.children.length = 0; screen.refresh(ctx); };
    assert.equal(dealtEl.hidden, false, 'the dealt section shows');
    const dealtCards = () => findAll(dealtEl, (n) => n.classList && n.classList.contains('sf-cru-card--dealt'));
    assert.equal(dealtCards().length, 3, 'three big cards');
    assert.equal(screen._cards.hidden, true, 'the shelf waits behind Browse all');
    assert.equal(screen._filters.hidden, true, 'filters ride the shelf');

    // A click on a dealt card INSPECTS it (since 9b3b0f1930c, 2026-11-20): the purchase is the
    // inspector's explicit Install button, so a stray click never spends. No purchase leaves here.
    dealtCards()[0].click();
    assert.equal(emitted.some(([name]) => name === 'run:draftPickRequested'), false, 'a card click only inspects');

    // Browse all swaps the featured hand for the whole catalog (every row, dealt ones included).
    screen._browseBtn.click();
    repaint();
    assert.equal(screen._cards.hidden, false, 'Browse all opens the shelf');
    assert.equal(dealtCards().length, 0, 'the featured hand gives way to the catalog');
    const shelfRows = findAll(screen._cards, (n) => n.classList && n.classList.contains('sf-cru-card'));
    assert.equal(shelfRows.length, 5, 'the catalog lists every row');

    // S15 — a synthesis row wears the room's only gold: the card that consumed the build's own
    // parts must read as the super-card it is, dealt or shelved.
    const golden = mkOffer('evo1', { kind: 'evolution', verb: 'Evolve' });
    offers.push(golden);
    repaint();
    const evoRow = findAll(screen._cards, (n) => n.dataset && n.dataset.offerId === 'evo1')[0];
    assert.ok(evoRow, 'the synthesis row renders on the shelf');
    assert.equal(evoRow.classList.contains('sf-cru-card--evo'), true, 'and it is gold');
    const plainRow = findAll(screen._cards, (n) => n.dataset && n.dataset.offerId === 's1')[0];
    assert.equal(plainRow.classList.contains('sf-cru-card--evo'), false, 'a plain card is not');
  } finally {
    globalThis.document = savedDocument;
  }
});
