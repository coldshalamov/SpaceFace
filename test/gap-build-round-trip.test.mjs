// fh2-gap-build-round-trip: both doors are one game, proven on one shared profile through the
// live producers only. A Swarm run is played to its settle; the build it flew is read back
// through the rig screen's own model; its rig is bought at the real Shipworks counter; a second
// Swarm run is launched through the real door. Nothing here writes a field the game would have
// written. The two stand-ins for main.js's boot choreography are named in the code (a launch
// puts the run's hull on through the ships writer; leaving Swarm opens the Adventure game
// through the same writers a new game uses).
//
// The second half pins the owner's rule, not the brief's first wording. "Nothing makes the next
// run statistically stronger" (design/overhaul/04_SWARM.md §9) and "every Swarm run starts equal"
// (design/overhaul/00_RULINGS.md, 12-08). The Adventure purchase stays on the Adventure hull: the
// next Swarm run starts bare and its compile reads none of it. What crosses is the record — the
// build you flew, priced on the Adventure shelf.
// Run: node --test test/gap-build-round-trip.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';

import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { runXpForLevel } from '../src/core/runState.js';
import { makeBudgetApi } from '../src/systems/spawnBudget.js';
import { runSession } from '../src/systems/runSession.js';
import { survivalResults } from '../src/systems/survivalResults.js';
import { survivalRun, SURVIVAL_WAVE_INTRO_TICKS } from '../src/systems/survivalRun.js';
import { survivalWave } from '../src/systems/survivalWave.js';
import { survivalDraft } from '../src/systems/survivalDraft.js';
import { ships, makeShipEntitySpec, stationShopOffer } from '../src/systems/ships.js';
import { MODULES } from '../src/data/modules.js';
import { economy } from '../src/systems/economy.js';
import { createProductionCapitalBossEncounters } from '../src/systems/capitalBossRuntime.js';
import {
  resetCrucibleMetaForTests, useCrucibleMetaClock, useCrucibleMetaStorage,
} from '../src/systems/survivalRecords.js';
import { SURVIVAL_COHORT_TAG } from '../src/systems/waveMaterialization.js';
import { attackModifiersFromFit } from '../src/combat/adventureAttackReaders.js';
import { NEW_GAME } from '../src/data/newGameDefaults.js';
import { WEAPONS } from '../src/data/weapons.js';
import { SWARM_RULESET } from '../src/data/swarmMode.js';
import { SWARM_RANK_SHOT_ID, SWARM_RANK_BOUNCE_ID } from '../src/data/swarmRanks.js';
import { applyFirstHourDefaults } from '../src/data/firstHourProfileKeys.js';
import { readProfileSettings } from '../src/core/graphicsProfileBootstrap.js';
import { swarmPlaySetup, requestCrucibleRun } from '../src/ui/crucibleLaunch.js';
import { installSandboxGameStartedHook } from '../src/ui/sandbox/sandboxSetup.js';
import { createShipStage, fittedRanksModel, bestSwarmRunBlock } from '../src/ui/station/screens/shipworks.js';
import { recordSwarmBuild } from '../src/ui/uiRoot.js';
import { fakeDom, findAll } from './helpers/fake-dom.mjs';

const DT = 1 / 60;
const SEED = 4242;
const ARENA = 'helios_core';
const HULL = 'ship_hornet';
// Twin Mount I: the rank-one +1 Shot rig Helios stocks (pilotAdventure's hour-one offer).
const RIG = 'mod_twin_mount_mk1';
const RIG_PRICE = 1200;
const BUILD = 'Gunline';
const gun = WEAPONS.find((w) => w.id === 'wpn_pulse_laser_s');

function memoryStorage() {
  const map = new Map();
  return {
    getItem(key) { return map.has(key) ? map.get(key) : null; },
    setItem(key, value) { map.set(String(key), String(value)); },
    removeItem(key) { map.delete(key); },
  };
}

/** The same fake DOM the Shipworks fit tests drive the real stage with. */
function shipworksDom() {
  const doc = fakeDom();
  const make = doc.createElement;
  const regions = new Map();
  doc.createElement = (tag) => {
    const node = make(tag);
    node.ownerDocument = doc;
    node.hidden = true;
    node.style.removeProperty = (key) => { delete node.style[key]; };
    node.hasAttribute = (key) => node.getAttribute(key) !== null;
    node.removeEventListener = () => {};
    node.remove = () => {};
    node.prepend = (...children) => children.forEach((child) => node.appendChild(child));
    node.insertBefore = (child) => node.appendChild(child);
    node.after = () => {}; node.before = () => {};
    node.replaceChildren = (...children) => { node.children.length = 0; children.forEach((child) => node.appendChild(child)); };
    node.getBoundingClientRect = () => ({ x: 0, y: 0, left: 0, top: 0, width: 0, height: 0 });
    node.getContext = () => null;
    node.contains = (child) => child?.parentNode === node;
    Object.defineProperty(node, 'childElementCount', { get() { return node.children.length; } });
    node.querySelector = (selector) => {
      if (selector === '.sx-sw-circuit') return circuit;
      if (node.className === 'sx-sw-lot-dialog') {
        node.dialogParts ||= new Map();
        if (!node.dialogParts.has(selector)) node.dialogParts.set(selector, doc.createElement('div'));
        return node.dialogParts.get(selector);
      }
      if (node.className.split(/\s+/).includes('sx-sw')) {
        if (!regions.has(selector)) regions.set(selector, doc.createElement('div'));
        return regions.get(selector);
      }
      if (/^\[data-gauge-(?:value|ghost)\]$/.test(selector)) {
        node.gaugeNodes ||= new Map();
        if (!node.gaugeNodes.has(selector)) node.gaugeNodes.set(selector, doc.createElement('span'));
        return node.gaugeNodes.get(selector);
      }
      // The chooser and the fit panel write their rows as HTML; a control query rebuilds the one
      // button the markup holds, with the attributes its click handler reads.
      const attr = selector.match(/^\[(data-(?:buyship|buyfit|rig-buy|fit-inv))(?:="([^"]*)")?\]$/);
      if (!attr) return null;
      const button = [...node.innerHTML.matchAll(/<button\b[^>]*>/g)]
        .find(([html]) => html.includes(`${attr[1]}="${attr[2] || ''}`));
      if (!button) return null;
      const control = doc.createElement('button');
      for (const [, key, value] of button[0].matchAll(/([\w-]+)="([^"]*)"/g)) control.setAttribute(key, value);
      control.disabled = /\sdisabled(?:\s|>)/.test(button[0]);
      control.innerHTML = node.innerHTML.slice(button[0].length + button.index).split('</button>')[0];
      control.parentNode = node;
      control.closest = (sel) => sel === `[${attr[1]}]` ? control : null;
      return control;
    };
    node.fire = async (target) => {
      for (const handler of node.listeners.click || []) await handler({ target, preventDefault() {}, stopPropagation() {} });
    };
    return node;
  };
  doc.createComment = () => doc.createElement('comment');
  doc.createElementNS = (_ns, tag) => doc.createElement(tag);
  doc.documentElement = doc.createElement('html');
  doc.body = doc.createElement('body');
  const circuit = doc.createElement('div');
  circuit.className = 'sx-sw-circuit';
  return { doc, regions, circuit };
}

const hasClass = (node, name) => node.className.split(/\s+/).includes(name);

function activeShip(state) {
  return state.player.ownedShips[state.player.activeShipIndex];
}

test('one shared profile: a Swarm build reaches the Adventure rig screen priced, and the next Swarm run still starts equal', async () => {
  resetCrucibleMetaForTests();
  useCrucibleMetaClock(() => '2026-12-11T00:00:00.000Z');
  useCrucibleMetaStorage(memoryStorage());

  // The owner stack the real route runs, on one state and one bus for the whole round trip.
  const state = createGameState(SEED);
  const raw = createBus();
  const emitted = [];
  const bus = {
    on: raw.on.bind(raw), off: raw.off.bind(raw), once: raw.once.bind(raw),
    emit(event, payload) { emitted.push({ event, payload }); raw.emit(event, payload); },
  };
  const budget = makeBudgetApi(state);
  const helpers = {
    spawnBudget: budget,
    routeCombatDamage(packet) { return packet; },
    spawnEntity(spec) {
      const id = state.nextEntityId++;
      const entity = { ...spec, id, alive: true, pos: spec.pos ? { x: spec.pos.x, z: spec.pos.z } : { x: 0, z: 0 } };
      state.entities.set(id, entity);
      state.entityList.push(entity);
      return entity;
    },
  };
  const world = { enterSector() { return true; }, relocatePlayerInSector() { return true; } };
  const registry = { get: (name) => ({ ships, economy, survivalDraft, runSession, world })[name] || null };
  const ctx = { state, bus, helpers, registry };
  economy.init(ctx);
  ships.init(ctx);
  runSession.init(ctx);
  survivalResults.init(ctx);
  survivalRun.init(ctx);
  survivalWave.init(ctx);
  survivalDraft.init(ctx);
  const capSys = createProductionCapitalBossEncounters();
  capSys.init(ctx);
  raw.on('entity:destroyed', (p) => budget.releaseEntity(p && p.id));
  // The profile's build record has one writer: the listener uiRoot registers on the run's settle.
  bus.on('run:resultsReady', (payload) => recordSwarmBuild(state, bus, payload));
  installSandboxGameStartedHook(bus, ctx);

  const named = (event) => emitted.filter((entry) => entry.event === event);
  const step = (n = 1) => {
    for (let i = 0; i < n; i++) {
      state.tick += 1;
      state.simTime += DT;
      survivalRun.update(DT);
      survivalWave.update(DT);
      capSys.update(DT);
    }
  };

  /** The rig screen, docked at Helios: the real stage, read through its own model and its DOM. */
  async function atTheRig(fn) {
    const keys = ['document', 'window', 'requestAnimationFrame', 'cancelAnimationFrame', 'setTimeout', 'clearTimeout', 'getComputedStyle'];
    const previous = new Map(keys.map((key) => [key, globalThis[key]]));
    const dom = shipworksDom();
    globalThis.document = dom.doc;
    globalThis.window = { innerWidth: 1920, innerHeight: 1080, addEventListener() {}, removeEventListener() {},
      matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }) };
    globalThis.getComputedStyle = () => ({ position: 'static' });
    globalThis.requestAnimationFrame = () => 1; globalThis.cancelAnimationFrame = () => {};
    globalThis.setTimeout = () => 1; globalThis.clearTimeout = () => {};
    state.render = { renderer: { getContext: () => ({ isContextLost: () => true }) } };
    const stage = createShipStage({ state, bus, screenMemory: {
      read: (_screen, key, fallback) => ({ mode: 'fleet' })[key] ?? fallback, set() {},
    } });
    stage.onShow();
    const panel = () => dom.circuit.children.find((node) => hasClass(node, 'sx-rig-fit')) || null;
    // The stub keeps innerHTML as its markup string: read that with the tags stripped, so the
    // check sees the words a browser lays out from the same markup.
    const text = (node) => findAll(node, () => true)
      .flatMap((n) => [n.textContent || '', String(n.innerHTML || '').replace(/<[^>]+>/g, ' ')])
      .join(' ');
    try {
      return await fn({ stage, dom, panel, text, model: () => fittedRanksModel(state, activeShip(state)) });
    } finally {
      stage.dispose();
      for (const [key, value] of previous) { if (value === undefined) delete globalThis[key]; else globalThis[key] = value; }
    }
  }

  /** Leaving Swarm for the Adventure game: the run ends and a berth game opens through its own writers. */
  function backAtTheBerth() {
    if (state.run && state.run.phase && state.run.phase !== 'inactive') {
      bus.emit('run:transitionRequested', { expectedPhase: state.run.phase, nextPhase: 'inactive', reason: 'left', tick: state.tick });
    }
    if (economy.newGame) economy.newGame();
    ships.newGame();
    // runBootstrapScene's own line for every new game: the starting purse.
    state.player.credits = NEW_GAME.credits || 5000;
    state.ui.docked = true;
    state.ui.dockedStationId = 'station_helios';
  }

  /** Through the real door: the Swarm launch request, then main.js's boot putting the run's hull on. */
  function launchSwarm(seed) {
    state.ui.docked = false;
    const setup = swarmPlaySetup({ seed, arenaId: ARENA, hullId: HULL });
    assert.ok(setup, 'the Swarm door builds a launch');
    assert.equal(requestCrucibleRun(bus, setup, SWARM_RULESET), true, 'the door accepts the launch');
    // main.js's boot, call for call: the run's hull goes on through the ships writer, then
    // runBootstrapScene seats the player on it, before the scene is prepared.
    ships.newGame({ unfittedHullId: setup.hullId });
    state.player.credits = NEW_GAME.credits || 5000;
    const player = helpers.spawnEntity(makeShipEntitySpec(setup.hullId, {
      team: 0, factionId: 'faction_free', isPlayer: true, player: state.player,
      fittings: state.player.ownedShips[state.player.activeShipIndex]?.fittings || [], pos: { x: 0, z: 0 },
    }));
    state.playerId = player.id;
    bus.emit('game:scenePrepared', { crucibleLaunch: true });
    assert.equal(state.run.kind, 'survival');
    assert.equal(state.run.ruleset, SWARM_RULESET);
    return setup;
  }

  // ── Before: a pilot who has never flown Swarm opens the rig screen at Helios. ──────────────
  backAtTheBerth();
  const creditsBefore = state.player.credits;
  await atTheRig(({ panel, text, model }) => {
    assert.ok(panel(), 'the fitted-ranks panel is on the rig screen');
    assert.equal(model().best, null, 'no Swarm run has been flown, so no build is listed');
    assert.doesNotMatch(text(panel()), /Best Swarm run/, 'nothing claims a run that never happened');
  });

  // ── The Swarm run: round 1 flown, two +1 Shot cards taken from the live hand, the run ends. ──
  launchSwarm(SEED);
  bus.emit('run:transitionRequested', { expectedPhase: 'loadout', nextPhase: 'draft', reason: 't', tick: 0 });
  assert.equal(state.run.phase, 'draft');
  bus.emit('run:draftPickRequested', { offerId: null });
  step(4);
  for (let i = 0; i < 4 && state.run.phase === 'refit'; i++) { bus.emit('run:refitClosed', {}); step(4); }
  step(SURVIVAL_WAVE_INTRO_TICKS + 8);
  assert.equal(state.run.phase, 'active');
  assert.equal(state.run.wave, 1);
  bus.emit('run:awardRequested', { xp: runXpForLevel(3) - state.run.xp, reason: 'wave_cleared', wave: 1 });
  const cleared = () => named('run:waveCleared').some((e) => e.payload?.wave === 1);
  for (let i = 0; i < 40000 && !cleared(); i++) {
    for (const e of state.entityList) {
      if (!e.alive || e.data?.runCohort !== SURVIVAL_COHORT_TAG) continue;
      e.alive = false;
      bus.emit('entity:killed', { id: e.id, tick: state.tick });
      bus.emit('entity:destroyed', { id: e.id, tick: state.tick });
    }
    step();
  }
  assert.ok(cleared(), 'round 1 calls itself cleared');
  for (let i = 0; i < 600 && state.run.phase !== 'draft'; i++) step();
  assert.equal(state.run.phase, 'draft', 'the cleared round returns to the pause');
  for (let take = 0; take < 2; take++) {
    const index = state.run.pilot.offer.cards.indexOf(SWARM_RANK_SHOT_ID);
    assert.ok(index >= 0, 'the live hand deals +1 Shot');
    bus.emit('run:pilotCardRequested', { index });
  }
  assert.equal(state.run.pilot.nodes.filter((id) => id === SWARM_RANK_SHOT_ID).length, 2, 'two ranks are held');

  bus.emit('run:endRequested', { outcome: 'defeat', reason: 'dead', tick: state.tick });
  for (let i = 0; i < 600 && named('run:resultsReady').length === 0; i++) step();
  const result = named('run:resultsReady').at(-1)?.payload;
  assert.ok(result, 'the run settles');
  assert.equal(result.ruleset, SWARM_RULESET);

  // The record the settle wrote: the sayable name and the ranks it was named from.
  const record = applyFirstHourDefaults('profile', state.settings).bestSwarmBuild;
  assert.equal(record.name, BUILD, 'a two-rank gun build is Gunline');
  assert.equal(record.score, result.score, 'the record carries the settled score');
  assert.equal(record.pending, true, 'Static has yet to say it');
  assert.deepEqual(record.ranks, { [SWARM_RANK_SHOT_ID]: 2 }, 'the record keeps the ranks the build flew');

  // ── Back at the rig screen: the build you flew is listed, priced. ──────────────────────────
  backAtTheBerth();
  await atTheRig(async ({ panel, text, model, dom }) => {
    assert.equal(model().best?.name, BUILD, 'the rig model reads the build off the shared profile');
    assert.deepEqual(model().best.rows.map((row) => [row.id, row.rank, row.held, row.defId, row.price]),
      [[SWARM_RANK_SHOT_ID, 2, 0, RIG, RIG_PRICE]], 'the build lists its card with the counter\'s price');
    const shown = text(panel());
    assert.match(shown, /Best Swarm run/, 'the panel names the run');
    assert.ok(shown.includes(BUILD), 'the panel lists the build you earned');
    assert.match(shown, /1,200 cr/, 'the price is on the screen');

    // The real purchase: the listed row opens the counter, the counter's Buy & Fit buys it.
    const row = findAll(panel(), (node) => node.getAttribute?.('data-rig-buy') === RIG)[0];
    assert.ok(row && !row.disabled, 'the priced row is a live control');
    row.click();
    const chooser = dom.regions.get('.sx-sw__chooser');
    assert.ok(chooser, 'the priced row opens the module chooser');
    const buy = chooser.querySelector(`[data-buyfit="${RIG}"]`);
    assert.ok(buy, 'the counter lists the build\'s rig');
    assert.match(buy.getAttribute('data-fit-slot') || '', /^\d+$/, 'the chooser opened on a slot, so the buy fits');
    await chooser.fire(buy);
  });
  const purchase = named('module:purchased').at(-1)?.payload;
  assert.ok(purchase, 'the real counter sold the rig');
  assert.equal(purchase.defId, RIG);
  assert.equal(state.player.credits, creditsBefore - RIG_PRICE, 'the shelf price left the purse');
  const berthHull = activeShip(state);
  assert.ok(berthHull.fittings.includes(RIG), 'the rig is bolted onto the Adventure hull');
  await atTheRig(({ panel, text, model }) => {
    assert.equal(model().best.rows[0].held, 1, 'the bought rank reads as held');
    assert.equal(model().held.find((card) => card.id === SWARM_RANK_SHOT_ID)?.rank, 1, 'the fit panel shows the rank card');
    assert.ok(findAll(panel(), (node) => hasClass(node, 'sx-rig-card')).length === 1, 'one rank card on the screen');
    assert.match(text(panel()), /Best Swarm run/, 'the best run stays listed');
  });

  // ── The next Swarm run, through the same door: it starts equal. ────────────────────────────
  const launch = launchSwarm(SEED + 1);
  const hull = activeShip(state);
  assert.equal(hull.defId, HULL, 'the run flies the hull the door launched');
  assert.ok(hull.fittings.includes(launch.retryOpeningEquipment.gun.defId), 'the free opening gun is fitted');
  assert.equal(hull.fittings.includes(RIG), false, 'the Adventure purchase is not on the Swarm hull');
  assert.deepEqual(attackModifiersFromFit({ data: { fittings: hull.fittings } }, gun), [],
    'the Swarm hull compiles bare: nothing from the hangar crosses');
  assert.equal(applyFirstHourDefaults('profile', state.settings).bestSwarmBuild.name, BUILD,
    'the record outlives the launch: it is the one thing both doors read');
  capSys.destroy?.();
  runSession.destroy?.();
});

// Fix round for the R-review defects (dd1590c827a): the Bounce rank priced off a stateless
// offer read said "Not stocked here" at Helios while the counter on the same screen sold
// Bank Shot, and a best build with nothing left to buy rendered a heading over an empty list.
// Stand-in, named: the settle is the live `recordSwarmBuild` writer (the function uiRoot
// registers on `run:resultsReady`, as in the flight test above) fed a settled run's shape —
// kind survival, pilot nodes holding the picks the draft dealt. The pricing, the ticket gate
// and the block are the live rig-screen code.
test('Bounce at Helios prices exactly as the counter does; a build with nothing to buy says so, and a rankless record shows no block', () => {
  const bankShot = MODULES.find((def) => def.id === 'mod_bank_shot');
  assert.ok(bankShot, 'Bank Shot is on the shelf data');

  /** A docked-at-Helios pilot whose settled Swarm run flew Bounce twice, written by the live
   *  settle listener. `ticket` is the first starter ticket settled — the state the counter
   *  reads when it opens Bank Shot's shelf. */
  function bouncePilot({ ticket = true } = {}) {
    const state = createGameState(SEED);
    state.ui.docked = true;
    state.ui.dockedStationId = 'station_helios';
    state.player.pilot = { ...(state.player.pilot || {}), fitted: {} };
    if (ticket) state.missions.starterJobStep = { starter_hitch: 1 };
    state.run = { kind: 'survival', pilot: { nodes: [SWARM_RANK_BOUNCE_ID, SWARM_RANK_BOUNCE_ID] } };
    const bus = createBus();
    assert.equal(recordSwarmBuild(state, bus, { ruleset: SWARM_RULESET, outcome: 'defeat', score: 512 }), true,
      'the settle writer records the Bounce run');
    return state;
  }
  const hull = { defId: HULL, fittings: [] };
  const bounceRow = (state) => fittedRanksModel(state, hull).best?.rows.find((row) => row.id === SWARM_RANK_BOUNCE_ID);

  // After the first ticket, at the dock that stocks it: the panel's price IS the counter's.
  const afterTicket = bouncePilot();
  const counterOffer = stationShopOffer(bankShot, 'station_helios', afterTicket);
  assert.equal(counterOffer?.price, 1500, 'the counter stocks Bank Shot at Helios after the ticket');
  const priced = bounceRow(afterTicket);
  assert.equal(priced.defId, 'mod_bank_shot', 'the panel names the counter\'s rig');
  assert.equal(priced.price, counterOffer.price, 'the panel price equals the counter price for this state');
  assert.deepEqual([priced.rank, priced.held], [2, 0], 'two Bounce flown, none held');

  // Before the ticket, the same dock and the same record: neither the panel nor the counter
  // stocks it — pricing follows the live state both ways, never a stateless read.
  const beforeTicket = bouncePilot({ ticket: false });
  assert.equal(stationShopOffer(bankShot, 'station_helios', beforeTicket), null, 'the gate holds at the counter');
  assert.equal(bounceRow(beforeTicket).price, null, 'and in the panel: no price before the ticket');

  // A station that really does not stock Bank Shot: priced null, and sayable in the block words.
  const elsewhere = bouncePilot();
  elsewhere.ui.dockedStationId = 'station_ceres';
  assert.equal(stationShopOffer(bankShot, 'station_ceres', elsewhere), null, 'Ceres has no Bank Shot offer');
  const notStocked = bounceRow(elsewhere);
  assert.deepEqual([notStocked.defId, notStocked.price], [null, null], 'the row admits there is nothing to buy here');

  const previousDocument = globalThis.document;
  globalThis.document = fakeDom();
  try {
    assert.match(bestSwarmRunBlock(fittedRanksModel(elsewhere, hull).best, null).innerHTML,
      /Not stocked here/, 'the block says so at a station that does not stock it');

    // Fully held: every flown rank already on the pilot record — an honest line, no bare list.
    const held = bouncePilot();
    held.player.pilot.fitted = { [SWARM_RANK_BOUNCE_ID]: 2 };
    const heldModel = fittedRanksModel(held, hull);
    assert.deepEqual(heldModel.best.rows, [], 'nothing is left to buy');
    const heldBlock = bestSwarmRunBlock(heldModel.best, null).innerHTML;
    assert.match(heldBlock, /Every rank of Gunline is already on your hull\./, 'the block says the build is complete');
    assert.doesNotMatch(heldBlock, /<ul[\s>]/, 'no empty list under the heading');

    // A rankless old record (saved before ranks rode the record): no block at all.
    const oldRecord = bouncePilot();
    oldRecord.settings.bestSwarmBuild = { name: 'Gunline', score: 40, pending: false };
    assert.equal(fittedRanksModel(oldRecord, hull).best, null, 'a rankless record lists no build');

    // A bare-name record, written by the live settle writer for a run that flew no ranked
    // card (payload buildName, no ranks): likewise no block, never a heading over nothing.
    const bare = createGameState(SEED);
    bare.ui.docked = true;
    bare.ui.dockedStationId = 'station_helios';
    bare.run = { kind: 'survival', pilot: { nodes: [] } };
    assert.equal(recordSwarmBuild(bare, createBus(),
      { ruleset: SWARM_RULESET, outcome: 'defeat', score: 12, buildName: 'Drifter' }), true,
      'the settle writer records the bare-name run');
    assert.deepEqual(applyFirstHourDefaults('profile', bare.settings).bestSwarmBuild.ranks, {},
      'the bare-name record carries no ranks');
    assert.equal(fittedRanksModel(bare, hull).best, null, 'a bare-name record lists no build');
  } finally {
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
  }
});

test('a profile saved before the ranks rode the record loads with no ranks and keeps its name', () => {
  const old = { name: 'Gunline', score: 40, pending: false };
  assert.deepEqual(applyFirstHourDefaults('profile', { bestSwarmBuild: old }).bestSwarmBuild,
    { ...old, ranks: {} }, 'the old shape gains the empty ranks map');
  const read = readProfileSettings({ getItem: () => JSON.stringify({ settings: { bestSwarmBuild: old } }) }).bestSwarmBuild;
  assert.equal(read.name, 'Gunline');
  assert.deepEqual(read.ranks, {});
});
