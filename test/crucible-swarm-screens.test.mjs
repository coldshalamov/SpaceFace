// SWARM-05 — the functional screen wiring the arcade mode reads and writes through:
// sell-back, the card lock that carries into the next armory, the build-recommended
// shelf, the door's Hangar ledger, the results take, and the HUD's boss meter.
//
// The harness drives the REAL owners — runSession owns state.run and the wallet,
// survivalDraft owns the armory, ships owns fittings — the same seams the screens emit on.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { swarmPurchasePrice, swarmSellPrice } from '../src/data/survivalDraft.js';
import { verbBuildFamily, summarizeRunBuild } from '../src/data/runModifiers.js';
import { TECH_NODES } from '../src/data/tech.js';
import { economy } from '../src/systems/economy.js';
import { runSession } from '../src/systems/runSession.js';
import { ships } from '../src/systems/ships.js';
import { survivalDraft } from '../src/systems/survivalDraft.js';
import { loadCrucibleMeta, resetCrucibleMetaForTests, saveCrucibleMeta, useCrucibleMetaStorage } from '../src/systems/survivalRecords.js';
import { clearCrucibleSetup } from '../src/ui/crucibleLaunch.js';
import { mountScreen, findAll } from './helpers/fake-dom.mjs';
import { survivalHud } from '../src/ui/survivalHud.js';
import { crucibleScreen, resultCelebration, seatDialAboveFoot, swarmStarAsks, DIAL_FOOT_GAP_PX, DIAL_FOOT_MIN_INSET_PX } from '../src/ui/screens/crucible.js';

const SWARM = 'swarm';
const ARENA = 'helios_core';
const SEED = 4242;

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
  // The door unlocks the run arsenal; mirror that so fitting is what is under test.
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

function beginSwarm(h, { credits = 0 } = {}) {
  h.bus.emit('run:beginRequested', {
    kind: 'survival', ruleset: SWARM, seed: SEED, arenaId: ARENA,
  });
  if (credits > 0) {
    h.bus.emit('run:awardRequested', { credits, reason: 'test:purse' });
  }
  h.bus.emit('run:transitionRequested', {
    expectedPhase: 'loadout', nextPhase: 'draft', reason: 't', tick: 0,
  });
  return h.state.run;
}

function transition(h, from, to) {
  h.bus.emit('run:transitionRequested', { expectedPhase: from, nextPhase: to, reason: 't', tick: 0 });
}

function reopenDraft(h) {
  transition(h, 'draft', 'wave_intro');
  transition(h, 'wave_intro', 'active');
  transition(h, 'active', 'cleanup');
  transition(h, 'cleanup', 'draft');
}

function named(emitted, event) {
  return emitted.filter((entry) => entry.event === event);
}

function activeFittings(h) {
  const p = h.state.player;
  return p.ownedShips[p.activeShipIndex].fittings;
}

function fakeDom() {
  const make = (tagName) => {
    const node = {
      tagName,
      id: '',
      className: '',
      textContent: '',
      children: [],
      parentNode: null,
      style: {},
      dataset: {},
      attributes: {},
      listeners: {},
      appendChild(child) { child.parentNode = this; this.children.push(child); return child; },
      setAttribute(name, value) { this.attributes[name] = String(value); },
      addEventListener(name, fn) { (this.listeners[name] = this.listeners[name] || []).push(fn); },
    };
    node.classList = {
      add(...names) { node.className = [...node.className.split(/\s+/), ...names].filter(Boolean).join(' '); },
      contains(name) { return node.className.split(/\s+/).includes(name); },
    };
    return node;
  };
  const head = make('head');
  head.id = 'head';
  return { head, createElement: make, getElementById: () => null, _make: make };
}

function textLines(node, out = []) {
  if (node.children.length) {
    for (const child of node.children) textLines(child, out);
  } else if (node.textContent) {
    out.push(node.textContent);
  }
  return out;
}

/* ---- sell-back ------------------------------------------------------------ */

test('SWARM-05: sell price is half the shelf price, and unknowns have none', () => {
  const price = swarmPurchasePrice('wpn_pulse_laser_s');
  assert.ok(Number.isInteger(price) && price > 0);
  assert.equal(swarmSellPrice('wpn_pulse_laser_s'), Math.floor(price / 2));
  assert.equal(swarmSellPrice('mod_bank_shot'), Math.floor(swarmPurchasePrice('mod_bank_shot') / 2));
  assert.equal(swarmSellPrice('not_a_fitting'), null);
  assert.equal(swarmSellPrice(null), null);
});

test('SWARM-05: the ships authority consumes a spare by its own instanceId only', () => {
  const h = boot();
  const p = h.state.player;
  p.moduleInventory = [
    { defId: 'wpn_pulse_laser_s', instanceId: 'spare-1', count: 1 },
    { defId: 'wpn_pulse_laser_s', instanceId: 'spare-2', count: 1 },
  ];
  const taken = ships.takeInventoryModuleInstance('spare-2');
  assert.equal(taken.instanceId, 'spare-2');
  assert.equal(p.moduleInventory.length, 1);
  assert.equal(p.moduleInventory[0].instanceId, 'spare-1');
  assert.equal(ships.takeInventoryModuleInstance('stale-id'), null);
  assert.equal(p.moduleInventory.length, 1);
});

test('SWARM-05: selling a fitted swarm module pays half and empties the slot', () => {
  const h = boot();
  beginSwarm(h, { credits: 500 });
  // Buy a real card so a fitted module exists at a known slot.
  const offer = survivalDraft.currentOffers().find((o) => o.defId && o.available
    && o.kind !== 'hull' && o.kind !== 'service' && Number.isInteger(o.slotIndex));
  assert.ok(offer, 'a buyable fitting exists on the opening shelf');
  h.bus.emit('run:draftPickRequested', { offerId: offer.id });
  assert.equal(activeFittings(h)[offer.slotIndex], offer.defId, 'the buy is bolted on');
  // runSession commits REPLACE state.run — read the live run, never a held reference.
  const creditsAfterBuy = h.state.run.credits;

  h.bus.emit('run:refitSellRequested', { slotIndex: offer.slotIndex });
  const sell = named(h.emitted, 'run:refitChanged')
    .find((e) => e.payload.action === 'sell' && e.payload.ok);
  assert.ok(sell, 'the sell receipt lands');
  assert.equal(sell.payload.credits, swarmSellPrice(offer.defId));
  assert.equal(sell.payload.defId, offer.defId);
  assert.equal(activeFittings(h)[offer.slotIndex] === offer.defId, false, 'the slot is clear');
  assert.equal(h.state.run.credits, creditsAfterBuy + swarmSellPrice(offer.defId),
    'the wallet took half');
});

test('SWARM-05: selling a spare removes that record only, by instanceId', () => {
  const h = boot();
  beginSwarm(h, { credits: 100 });
  const p = h.state.player;
  p.moduleInventory = [
    { defId: 'wpn_pulse_laser_s', instanceId: 'spare-a', count: 1 },
    { defId: 'wpn_pulse_laser_s', instanceId: 'spare-b', count: 1 },
  ];
  h.bus.emit('run:refitSellRequested', { instanceId: 'spare-a' });
  const sell = named(h.emitted, 'run:refitChanged')
    .find((e) => e.payload.action === 'sell' && e.payload.ok);
  assert.ok(sell);
  assert.equal(p.moduleInventory.length, 1);
  assert.equal(p.moduleInventory[0].instanceId, 'spare-b', 'the other identical spare stays');
  assert.equal(h.state.run.credits, 100 + swarmSellPrice('wpn_pulse_laser_s'));

  // A stale id refuses without touching inventory or wallet.
  h.bus.emit('run:refitSellRequested', { instanceId: 'spare-a' });
  const last = named(h.emitted, 'run:refitChanged').pop();
  assert.equal(last.payload.ok, false);
  assert.equal(p.moduleInventory.length, 1);
  assert.equal(h.state.run.credits, 100 + swarmSellPrice('wpn_pulse_laser_s'));
});

test('SWARM-05: an empty sell request refuses instead of doing nothing silently', () => {
  const h = boot();
  beginSwarm(h);
  h.bus.emit('run:refitSellRequested', {});
  const last = named(h.emitted, 'run:refitChanged').pop();
  assert.equal(last.payload.action, 'sell');
  assert.equal(last.payload.ok, false);
  assert.ok(typeof last.payload.reason === 'string' && last.payload.reason.length > 0);
});

test('SWARM-05: a gauntlet run has no sell-back — there is no shop to sell to', () => {
  const h = boot();
  h.bus.emit('run:beginRequested', {
    kind: 'survival', ruleset: 'scored', seed: SEED, arenaId: 'cinder_run',
  });
  h.bus.emit('run:transitionRequested', {
    expectedPhase: 'loadout', nextPhase: 'draft', reason: 't', tick: 0,
  });
  h.state.player.moduleInventory = [{ defId: 'wpn_pulse_laser_s', instanceId: 's1', count: 1 }];
  h.bus.emit('run:refitSellRequested', { instanceId: 's1' });
  assert.equal(h.state.player.moduleInventory.length, 1, 'nothing was consumed');
  assert.equal(named(h.emitted, 'run:refitChanged').length, 0, 'no receipt at all');
});

/* ---- the card lock --------------------------------------------------------- */

test('SWARM-05: a held card travels into the next armory marked as such', () => {
  const h = boot();
  beginSwarm(h);
  const offers = survivalDraft.currentOffers();
  const keep = offers.find((o) => o.defId && !o.purchased
    && o.kind !== 'hull' && o.kind !== 'service');
  assert.ok(keep, 'a card to hold exists');
  h.bus.emit('run:draftLockRequested', { offerId: keep.id });
  const held = named(h.emitted, 'run:draftLockChanged').pop();
  assert.equal(held.payload.locked, true);
  assert.equal(held.payload.offerId, keep.id);
  // While the armory is still open the card reads as held.
  assert.equal(survivalDraft.currentOffers().find((o) => o.id === keep.id).held, true);

  h.bus.emit('run:draftPickRequested', { offerId: null });
  reopenDraft(h);
  const next = survivalDraft.currentOffers();
  const carried = next.filter((o) => o.lockedIn);
  assert.equal(carried.length, 1, 'exactly one card rode in on the hold');
  assert.equal(carried[0].id, keep.id);
  // And it is not duplicated: the same id appears once.
  assert.equal(next.filter((o) => o.id === keep.id).length, 1);
});

test('SWARM-05: the hold toggles off, and refuses services, hulls and ghosts', () => {
  const h = boot();
  beginSwarm(h);
  const offers = survivalDraft.currentOffers();
  const keep = offers.find((o) => o.defId && o.kind !== 'hull' && o.kind !== 'service');
  h.bus.emit('run:draftLockRequested', { offerId: keep.id });
  h.bus.emit('run:draftLockRequested', { offerId: keep.id });
  const released = named(h.emitted, 'run:draftLockChanged').pop();
  assert.equal(released.payload.locked, false, 'asking again lets the card go');

  const service = offers.find((o) => o.kind === 'service');
  assert.ok(service, 'the service counter is on the shelf');
  // The receipt log is cumulative — a refusal is no NEW event, so measure the delta.
  const beforeDeny = named(h.emitted, 'run:draftLockChanged').length;
  h.bus.emit('run:draftLockRequested', { offerId: service.id });
  assert.equal(named(h.emitted, 'run:draftLockChanged').length, beforeDeny,
    'a service row cannot ride a hold — no receipt at all');

  h.bus.emit('run:draftLockRequested', { offerId: 'bogus_card' });
  assert.equal(named(h.emitted, 'run:draftLockChanged').length, beforeDeny);
});

/* ---- recommended for your build ------------------------------------------- */

test('SWARM-05: the shelf is empty until the run has a build', () => {
  const h = boot();
  beginSwarm(h);
  assert.deepEqual(survivalDraft.recommendedOffers(), []);
});

test('SWARM-05: once the run leans into a family the shelf stocks it', () => {
  const h = boot();
  beginSwarm(h, { credits: 1000 });
  const offers = survivalDraft.currentOffers();
  // 'snarl' is the Web card — chain family by the build summary's own table.
  const snarl = offers.find((o) => o.verb === 'Web' && o.available);
  assert.ok(snarl, 'the Web card is on the shelf');
  h.bus.emit('run:draftPickRequested', { offerId: snarl.id });
  const build = summarizeRunBuild(h.state.run.modifiers);
  assert.equal(build.dominant, 'chain');
  const shelf = survivalDraft.recommendedOffers();
  assert.ok(shelf.length > 0 && shelf.length <= 3, 'three picks at most');
  assert.ok(shelf.every((o) => verbBuildFamily(o.verb) === 'chain'),
    'every recommendation feeds the run\'s dominant family');
  assert.ok(shelf.every((o) => !o.purchased), 'sold rows do not headline');
});

/* ---- the take on the results plate ----------------------------------------- */

test('SWARM-05: the celebration band reads the settled run, stars and all', () => {
  resetCrucibleMetaForTests();
  const previousDocument = globalThis.document;
  const doc = fakeDom();
  globalThis.document = doc;
  try {
    const result = {
      ruleset: SWARM,
      arenaId: 'helios_core',
      outcome: 'extracted',
      wave: 10,
      bankedBounty: 140,
      hangarBounty: 515,
      unlocksEarned: ['unlock_kit_ricochet'],
      bestLineId: 'swarm:helios_core:score',
      ladderDelta: {
        zones: { 0: { stars: 2, gained: 2 } },
        newStars: 2,
        newCheckpoint: { zoneIndex: 0, startWave: 10, purse: 45 },
      },
    };
    const band = resultCelebration(result);
    assert.ok(band, 'a swarm result earns the take');
    const lines = textLines(band).join(' | ');
    assert.match(lines, /NEW BEST/);
    assert.match(lines, /★★☆ · 2 new/);
    assert.doesNotMatch(lines, /Banked \+140 cr/);
    assert.doesNotMatch(lines, /515 cr/);
    assert.match(lines, /New starting kit: Ricochet Runner\./, 'the one new thing shows as an object, its id resolved to its label');
    assert.match(lines, /Round 10/);
    // Rooms are earned by champion kills, not stars (FND-PLAY-BETWEEN-RUNS).
    assert.doesNotMatch(lines, /opens at \d+ stars/, 'no star gate is left to promise');
    assert.match(lines, /Lagrange Rift — Opens on your first Iron Maw kill\./, 'the next locked room rides beside its one-line law');
    assert.doesNotMatch(lines, /lagrange_crucible/, 'the player reads the arena name, never its id');
  } finally {
    globalThis.document = previousDocument;
  }
});

test('the ordinary Swarm door shows an earned kit beside the ships, and picking it names the kit', () => {
  resetCrucibleMetaForTests();
  clearCrucibleSetup();
  const storage = new Map();
  const mem = {
    getItem: (k) => (storage.has(k) ? storage.get(k) : null),
    setItem: (k, v) => storage.set(String(k), String(v)),
    removeItem: (k) => storage.delete(k),
  };
  useCrucibleMetaStorage(mem);
  const profile = loadCrucibleMeta(mem);
  profile.unlocks.unlock_kit_web = { condition: 'finished_run', seed: 1, wavesCleared: 1, outcome: 'defeat' };
  saveCrucibleMeta(profile, mem);
  const door = Object.create(crucibleScreen);
  const oldDocument = globalThis.document;
  const clickNode = (mounted, node) => {
    assert.ok(node, 'the public control must be mounted');
    globalThis.document = mounted.doc;
    try { node.click(); } finally { globalThis.document = oldDocument; }
  };
  try {
    const mounted = mountScreen(door, { ctx: { state: createGameState(SEED) } });
    const kit = mounted.buttons.find((b) => b.dataset && b.dataset.starterId === 'web_weaver');
    assert.ok(kit, 'Web Weaver is on the Swarm door');
    assert.equal(kit.parentNode.hidden, false,
      'an earned kit stands beside the ships on ordinary Swarm (FND-PLAY-BETWEEN-RUNS fix)');
    const locked = mounted.buttons.find((b) => b.dataset && b.dataset.starterId === 'physics_toolkit');
    assert.ok(locked, 'an unearned kit is still listed');
    assert.equal(locked.parentNode.hidden, true, 'an unearned kit stays with the side modes');
    assert.match(textLines(mounted.root).join(' '), /Ship or starting kit/);
    clickNode(mounted, kit);
    assert.equal(kit.getAttribute('aria-pressed'), 'true', 'the picked kit reads as chosen');
    const sentence = findAll(mounted.root, (n) => (n.className || '').split(' ').includes('sf-crd-hull-sub'))[0];
    assert.ok(sentence, 'the hull sentence is mounted');
    assert.match(String(sentence.innerHTML || sentence.textContent || ''), /Stitch pursuers together/,
      'picking the kit names its loadout on the ordinary route');
  } finally {
    door.dispose?.();
    clearCrucibleSetup();
    resetCrucibleMetaForTests();
    useCrucibleMetaStorage(null);
  }
});

test('SWARM-05: a non-swarm result earns no band at all', () => {
  assert.equal(resultCelebration({ ruleset: 'scored', wave: 6 }), null);
  assert.equal(resultCelebration(null), null);
  // A swarm run with nothing settled earns no band: the locked-room goal line only
  // earns no band either.
  resetCrucibleMetaForTests();
  const previousDocument = globalThis.document;
  const doc = fakeDom();
  globalThis.document = doc;
  try {
    const band = resultCelebration({ ruleset: SWARM, arenaId: 'helios_core', wave: 3 });
    assert.equal(band, null);
  } finally {
    globalThis.document = previousDocument;
  }
});

/* ---- the stars name their price -------------------------------------------- */

test('the zone star asks are read off the banked marks', () => {
  // The common case: a clean clear banks clear+spotless, so the open ask is the chain.
  assert.deepEqual(swarmStarAsks({ stars: 2, bestChain: 0, zoneIndex: 0 }), ['a chain of 12']);
  assert.deepEqual(swarmStarAsks({ stars: 2, bestChain: 0, zoneIndex: 1 }), ['a chain of 18']);
  // A banked chain star with the clean star open reads the other way.
  assert.deepEqual(swarmStarAsks({ stars: 2, bestChain: 40, zoneIndex: 0 }), ['a spotless zone']);
  // One banked star means both asks are open.
  assert.deepEqual(swarmStarAsks({ stars: 1, bestChain: 0, zoneIndex: 1 }),
    ['a spotless zone', 'a chain of 18']);
  // The settle row's all-time chainHit is honored the same as a banked bestChain.
  assert.deepEqual(swarmStarAsks({ stars: 2, chainHit: true, zoneIndex: 0 }), ['a spotless zone']);
  // An explicit chainTarget (the settle row's own figure) beats the zone table.
  assert.deepEqual(swarmStarAsks({ stars: 2, chainTarget: 30, bestChain: 0, zoneIndex: 0 }),
    ['a chain of 30']);
  // Three banked stars — or a zone never entered — have no open ask to name.
  assert.deepEqual(swarmStarAsks({ stars: 3, bestChain: 0, zoneIndex: 0 }), []);
  assert.deepEqual(swarmStarAsks({ stars: 0, bestChain: 0, zoneIndex: 0 }), []);
  assert.deepEqual(swarmStarAsks({}), []);
});

test('the take names what the missing zone stars want', () => {
  resetCrucibleMetaForTests();
  const previousDocument = globalThis.document;
  const doc = fakeDom();
  globalThis.document = doc;
  try {
    const result = {
      ruleset: SWARM,
      arenaId: 'helios_core',
      outcome: 'extracted',
      wave: 20,
      ladderDelta: {
        zones: {
          0: { stars: 2, gained: 2, flawless: true, chainHit: false, chainTarget: 12 },
          1: { stars: 3, gained: 3, flawless: true, chainHit: true, chainTarget: 18 },
        },
        newStars: 5,
      },
    };
    const lines = textLines(resultCelebration(result)).join(' | ');
    assert.match(lines, /The Pack — ★★☆ · 2 new · still to earn: a chain of 12/,
      'the two-star zone finally says the third star wants a chain');
    assert.match(lines, /The Wing — ★★★ · 3 new/, 'the full house reads clean');
    assert.doesNotMatch(lines, /The Wing — ★★★ · 3 new · still to earn/,
      'a zone with nothing open names no ask');
    // A spotless-miss and a clear-only zone name their own asks too.
    const harder = resultCelebration({
      ruleset: SWARM, arenaId: 'helios_core', outcome: 'defeat', wave: 15,
      ladderDelta: {
        zones: {
          0: { stars: 1, gained: 1, flawless: false, chainHit: false, chainTarget: 12 },
        },
        newStars: 1,
      },
    });
    const lines2 = textLines(harder).join(' | ');
    assert.match(lines2, /The Pack — ★☆☆ · 1 new · still to earn: a spotless zone and a chain of 12/);
  } finally {
    globalThis.document = previousDocument;
  }
});

/* ---- the HUD boss meter ---------------------------------------------------- */

test('SWARM-05: the boss census reads champion bodies and nothing else', () => {
  const state = {
    entities: new Map([
      [1, { id: 1, alive: true, hull: 40, hullMax: 80, data: { boss: { kind: 'swarm', wave: 0 } } }],
      [2, { id: 2, alive: true, hull: 10, hullMax: 10, data: {} }],
      [3, { id: 3, alive: false, hull: 0, hullMax: 20, data: { boss: { kind: 'swarm', wave: 0 } } }],
    ]),
  };
  const vitals = survivalHud._bossVitals(state);
  assert.equal(vitals.count, 1, 'only the living champion counts');
  assert.equal(vitals.pct, 0.5);
  assert.equal(survivalHud._bossVitals({ entities: new Map() }), null);
  assert.equal(survivalHud._bossVitals({}), null);
});

test('SWARM-05: a living boss never reads as a dead zero-percent bar', () => {
  const state = {
    entities: new Map([
      [1, { id: 1, alive: true, hull: 0, hullMax: 680, data: { boss: { kind: 'swarm', wave: 0 } } }],
    ]),
  };
  const vitals = survivalHud._bossVitals(state);
  assert.equal(vitals.pct, 0.005, 'zero hull while still alive keeps a visible ember');
  assert.ok(vitals.pct > 0, 'the meter keeps a visible ember for the boss');

  // A fully stripped but living colossus: the bar is still its hull, the pips are dark.
  const stripped = {
    entities: new Map([
      [7, { id: 7, alive: true, hull: 340, hullMax: 680, data: { boss: { kind: 'swarm', wave: 0 } } }],
    ]),
    capitalBossEncounters: {
      fights: {
        fight: {
          bossId: 7,
          encounterId: 'capital_boss_hulk',
          terminal: null,
          plates: [{ id: 'rudder_plate', attached: false }, { id: 'bow_plate', attached: false }],
        },
      },
    },
  };
  const parts = survivalHud._bossVitals(stripped);
  assert.deepEqual(parts.plates.map((p) => p.attached), [false, false], 'every pip reads torn');
  assert.equal(parts.pct, 0.5, 'plates are pips: the bar is the hull, not a stripped 0.5%');
  assert.ok(parts.pct > 0, 'the bar is still the hull; plates are pips');
});

test('the death dial seats above the results foot so its legend never prints under a way out', () => {
  const plate = { clientHeight: 882 };
  const host = { style: {}, offsetParent: plate };
  assert.equal(seatDialAboveFoot(host, { offsetParent: plate, offsetTop: 736 }), 882 - 736 + DIAL_FOOT_GAP_PX);
  assert.equal(host.style.bottom, `${882 - 736 + DIAL_FOOT_GAP_PX}px`, 'the dial ends above the foot row');
  const low = { style: {}, offsetParent: plate };
  assert.equal(seatDialAboveFoot(low, { offsetParent: plate, offsetTop: 860 }), DIAL_FOOT_MIN_INSET_PX,
    'never lower than the authored inset');
  const unlaid = { style: {}, offsetParent: null };
  assert.equal(seatDialAboveFoot(unlaid, { offsetParent: null, getBoundingClientRect: () => ({ top: 0 }) },
    { innerHeight: 0 }), null);
  assert.equal(unlaid.style.bottom, undefined, 'a plate with no layout is left alone');
});
