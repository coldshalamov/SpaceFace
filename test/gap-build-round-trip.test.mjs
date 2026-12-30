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
import { ships, makeShipEntitySpec, buildSlotList } from '../src/systems/ships.js';
import { MODULES } from '../src/data/modules.js';
import { SHIPS } from '../src/data/ships.js';
import { economy } from '../src/systems/economy.js';
import { createProductionCapitalBossEncounters } from '../src/systems/capitalBossRuntime.js';
import { createSimulation } from '../src/core/sim.js';
import { save } from '../src/save/saveSystem.js';
import { installPlayerProfile } from '../src/save/store/playerProfile.js';
import {
  resetCrucibleMetaForTests, useCrucibleMetaClock, useCrucibleMetaStorage,
} from '../src/systems/survivalRecords.js';
import { SURVIVAL_COHORT_TAG } from '../src/systems/waveMaterialization.js';
import { attackModifiersFromFit } from '../src/combat/adventureAttackReaders.js';
import { NEW_GAME } from '../src/data/newGameDefaults.js';
import { WEAPONS } from '../src/data/weapons.js';
import { SWARM_RULESET } from '../src/data/swarmMode.js';
import { SWARM_RANK_SHOT_ID, SWARM_RANK_BOUNCE_ID, SWARM_RANK_PIERCE_ID, SWARM_RANK_MIND_ID, swarmRankCardIds } from '../src/data/swarmRanks.js';
import { applyFirstHourDefaults } from '../src/data/firstHourProfileKeys.js';
import { readProfileSettings, bootstrapProfileSettingsBeforeRegistry } from '../src/core/graphicsProfileBootstrap.js';
import { pumpUiFrame } from '../src/ui/uiFrameClock.js';
import { swarmPlaySetup, requestCrucibleRun } from '../src/ui/crucibleLaunch.js';
import { installSandboxGameStartedHook } from '../src/ui/sandbox/sandboxSetup.js';
import { createShipStage, fittedRanksModel, bestSwarmRunBlock } from '../src/ui/station/screens/shipworks.js';
import { recordSwarmBuild } from '../src/ui/uiRoot.js';
import { projectBridgeEvent } from '../src/sim/runtime/simEventBridge.js';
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
  // Every focus the stage puts on a chooser row, in order (the rows are rebuilt from markup).
  const focusLog = [];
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
      // A chooser row by the module it previews — one named, or the list's first — rebuilt from
      // the markup. A focus put on it is logged, so a test can see which row the chooser landed on.
      const previewed = selector.match(/^\[data-preview-module(?:="([^"]*)")?\]$/);
      if (previewed) {
        const tag = [...node.innerHTML.matchAll(/<li\b[^>]*>/g)]
          .find(([html]) => html.includes(`data-preview-module="${previewed[1] || ''}${previewed[1] ? '"' : ''}`));
        if (!tag) return null;
        const row = doc.createElement('li');
        for (const [, key, value] of tag[0].matchAll(/([\w-]+)="([^"]*)"/g)) row.setAttribute(key, value);
        row.focus = (opts) => focusLog.push({ row, opts });
        return row;
      }
      // The chooser and the fit panel write their rows as HTML; a control query rebuilds the one
      // button the markup holds, with the attributes its click handler reads.
      const attr = selector.match(/^\[(data-(?:buyship|buyfit|fit-inv))(?:="([^"]*)")?\]$/);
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
  return { doc, regions, circuit, focusLog };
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
  // The page only ever sees the settle through the worker's event bridge.
  bus.on('run:resultsReady', (payload) => recordSwarmBuild(state, bus, projectBridgeEvent('run:resultsReady', payload).flat));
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
  // Round 1's breath deals one card; this build wants the two hands a later breath deals.
  state.run.wave = 2;
  runSession._handLimit = state.run.pilot.banked;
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
    const row = findAll(panel(), (node) => node.tagName === 'button'
      && (node.getAttribute('aria-label') || '').startsWith('Buy one more'))[0];
    assert.ok(row && !row.disabled, 'the priced row is a live control');
    row.click();
    const chooser = dom.regions.get('.sx-sw__chooser');
    assert.ok(chooser, 'the priced row opens the module chooser');
    // On its next UI frame the chooser takes focus, as it does on the screen: onto the rig the key
    // named, where the hull's own slots land on the list's first row.
    pumpUiFrame();
    assert.notEqual(chooser.querySelector('[data-preview-module]')?.getAttribute('data-preview-module'), RIG,
      'the premise: the rig is not the first row of the list');
    assert.deepEqual(dom.focusLog.map(({ row: focused }) => focused.getAttribute('data-preview-module')), [RIG],
      'the chooser lands on the rig the key named');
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
    // The berth hull's one utility slot now carries Twin Mount I. A second copy has nowhere to
    // go — the chooser on that slot shows the rig "Equipped" and nothing to press — so the card
    // stays, says why, and carries no key.
    const utilitySlots = buildSlotList(SHIPS.find((ship) => ship.id === berthHull.defId)).filter((slot) => slot.type === 'utility');
    assert.equal(utilitySlots.length, 1, 'the premise: the berth hull has one utility slot');
    assert.deepEqual([model().best.rows[0].rank, model().best.rows[0].held, model().best.rows[0].buy, model().best.rows[0].note],
      [2, 1, null, 'no free utility slot'], 'a rig every utility slot already carries is not a key');
    assert.doesNotMatch(text(panel()), /Twin Mount I/, 'no key offers a copy that cannot be fitted');
  });

  // ── The next Swarm run, through the same door: it starts equal. ────────────────────────────
  const launch = launchSwarm(SEED + 1);
  const hull = activeShip(state);
  assert.equal(hull.defId, HULL, 'the run flies the hull the door launched');
  assert.ok(hull.fittings.includes(launch.loadout[0].defId), 'the free opening gun is fitted');
  assert.equal(hull.fittings.includes(RIG), false, 'the Adventure purchase is not on the Swarm hull');
  assert.deepEqual(attackModifiersFromFit({ data: { fittings: hull.fittings } }, gun), [],
    'the Swarm hull compiles bare: nothing from the hangar crosses');
  assert.equal(applyFirstHourDefaults('profile', state.settings).bestSwarmBuild.name, BUILD,
    'the record outlives the launch: it is the one thing both doors read');
  capSys.destroy?.();
  runSession.destroy?.();
});

// The panel quotes the counter; it never guesses. Stand-ins, named: the settle is the live
// `recordSwarmBuild` writer (the function uiRoot registers on `run:resultsReady`, as in the flight
// test above) fed a settled run's shape — kind survival, pilot nodes holding the picks the draft
// dealt; the purse is the boot's starting line; the first ticket's step and a researched tech are
// the pilot's own progress, given. Under test: the rig screen's quote on a state, against what
// the real counter on that same state refuses or charges (`ui:buyModule`, the chooser's intent).
test('the panel quotes the counter: its price is what the counter charges, its refusal is the counter\'s own, and a card Adventure cannot sell says so', () => {
  const BANK_SHOT = 'mod_bank_shot';
  const PIERCING_CORE = 'mod_piercing_core';
  // The rank-two +1 Shot rig: no station stocks it, so research is its only door.
  const TWIN_MOUNT = 'mod_twin_mount';
  const bounce = [SWARM_RANK_BOUNCE_ID, SWARM_RANK_BOUNCE_ID];

  /** A pilot docked at Helios whose best Swarm run flew `nodes`, and the real counter they face.
   *  `freeUtility` un-fits the stock hull's one utility module, through the ships writer;
   *  `fitUtility` is a rig that counter has already sold straight into that slot. */
  function pilot({ nodes = bounce, ticket = false, researched = [], credits = NEW_GAME.credits || 5000, freeUtility = false, fitUtility = null } = {}) {
    const state = createGameState(SEED);
    const raw = createBus();
    const emitted = [];
    const bus = {
      on: raw.on.bind(raw), off: raw.off.bind(raw), once: raw.once.bind(raw),
      emit(event, payload) { emitted.push({ event, payload }); raw.emit(event, payload); },
    };
    const ctx = { state, bus, helpers: {}, registry: { get: (name) => ({ economy })[name] || null } };
    economy.init(ctx);
    ships.init(ctx);
    economy.newGame();
    ships.newGame();
    state.player.credits = credits;
    state.player.researchedNodes = [...state.player.researchedNodes, ...researched];
    state.ui.docked = true;
    state.ui.dockedStationId = 'station_helios';
    const hull = state.player.ownedShips[state.player.activeShipIndex];
    const slotsOfHull = () => buildSlotList(SHIPS.find((ship) => ship.id === hull.defId));
    const utilitySlot = slotsOfHull().findIndex((slot) => slot.type === 'utility');
    if (freeUtility) {
      assert.equal(ships.unfitModule({ shipIndex: state.player.activeShipIndex, slotIndex: utilitySlot }), true, 'the utility slot is emptied');
    }
    if (fitUtility) {
      bus.emit('ui:buyModule', { defId: fitUtility, fitSlotIndex: utilitySlot });
      assert.equal(emitted.filter((entry) => entry.event === 'module:purchased').length, 1, 'the counter sold the rig into the utility slot');
      assert.equal(hull.fittings[utilitySlot], fitUtility, 'the rig is on the hull');
    }
    if (ticket) state.missions.starterJobStep = { starter_hitch: 1 };
    state.run = { kind: 'survival', pilot: { nodes } };
    assert.equal(recordSwarmBuild(state, bus, { ruleset: SWARM_RULESET, outcome: 'defeat', score: 512 }), true,
      'the settle writer records the run');
    return {
      state, bus, hull,
      row: (id) => fittedRanksModel(state, hull).best.rows.find((entry) => entry.id === id),
      /** The chooser's own intent at the counter; what it answers is the counter's verdict. */
      counter: (defId) => {
        bus.emit('ui:buyModule', { defId });
        return emitted.filter((entry) => ['module:purchased', 'module:fitRefused'].includes(entry.event)).at(-1);
      },
    };
  }

  // A card no Adventure fitting carries is Swarm's alone — never a pointer to a counter or a
  // tree that does not sell it. (Every ranked card is Swarm-only in the Pilot Tree.)
  const swarmOnly = pilot({ nodes: [SWARM_RANK_MIND_ID, SWARM_RANK_MIND_ID] });
  const mind = swarmOnly.row(SWARM_RANK_MIND_ID);
  assert.deepEqual([mind.defId, mind.price, mind.note, mind.buy], [null, null, 'Swarm only', null],
    'Strong Mind is flown in Swarm and bought nowhere');

  // Bounce at Helios before the first ticket: the counter keeps Bank Shot behind research and
  // says so. The panel names the rig, quotes no price and gives the counter's reason.
  const locked = pilot();
  const lockedRow = locked.row(SWARM_RANK_BOUNCE_ID);
  assert.equal(lockedRow.defId, BANK_SHOT, 'the row still names the rig the counter would sell');
  assert.deepEqual([lockedRow.price, lockedRow.note, lockedRow.buy], [null, 'needs research', null]);
  assert.equal(locked.counter(BANK_SHOT).payload.reason, 'research_required', 'the counter refuses it for that reason');

  // After the first ticket the shelf opens: the panel's price is the price the counter charges.
  // With the hull's utility slot free, the control opens the counter on that slot.
  const afterTicket = pilot({ ticket: true, freeUtility: true });
  const priced = afterTicket.row(SWARM_RANK_BOUNCE_ID);
  assert.deepEqual([priced.rank, priced.held, priced.defId, priced.price], [2, 0, BANK_SHOT, 1500],
    'two Bounce flown, none held, at the shelf price');
  assert.ok(priced.buy, 'affordable here, so the price is a control');
  const slotsOf = (who) => buildSlotList(SHIPS.find((ship) => ship.id === who.hull.defId));
  assert.equal(slotsOf(afterTicket)[priced.buy.slotIndex]?.type, 'utility',
    'the control opens the counter on the utility slot the rig would take');
  // The key names the rig the counter's row wears, never the card: the chooser lists "Bank
  // Shot" and has no row called Bounce.
  assert.equal(priced.buy.text, 'Buy Bank Shot · 1,500 cr');
  const purseBefore = afterTicket.state.player.credits;
  assert.equal(afterTicket.counter(BANK_SHOT).payload.price, priced.price, 'the counter charges exactly the quoted price');
  assert.equal(afterTicket.state.player.credits, purseBefore - priced.price, 'and it leaves the purse');

  // The stock hull's one utility slot taken: the counter would sell the rig there as a replace,
  // so the control still stands and names that slot, the one the counter offers the replace on.
  const occupied = pilot({ ticket: true });
  assert.equal(occupied.row(SWARM_RANK_BOUNCE_ID).price, 1500);
  assert.equal(slotsOf(occupied)[occupied.row(SWARM_RANK_BOUNCE_ID).buy.slotIndex]?.type, 'utility',
    'with no empty slot the key opens the utility slot the counter offers a replace on');

  // Short of credits: the counter's own words for it, and nothing to press.
  const short = pilot({ ticket: true, credits: 500 });
  assert.deepEqual([short.row(SWARM_RANK_BOUNCE_ID).price, short.row(SWARM_RANK_BOUNCE_ID).buy], [1500, null]);
  assert.match(short.row(SWARM_RANK_BOUNCE_ID).note, /^need 1,?000 cr$/, 'the counter\'s own words for a short purse');
  assert.equal(short.counter(BANK_SHOT).payload.reason, 'insufficient_credits');

  // A rig no station stocks, sold at its catalog price once researched: the panel quotes that
  // price too, and nothing before the research.
  assert.equal(pilot({ nodes: [SWARM_RANK_PIERCE_ID] }).row(SWARM_RANK_PIERCE_ID).price, null, 'no research, no price');
  const researched = pilot({ nodes: [SWARM_RANK_PIERCE_ID], researched: ['tech_attack_topology'], credits: 20000 });
  const core = researched.row(SWARM_RANK_PIERCE_ID);
  assert.deepEqual([core.defId, core.price], [PIERCING_CORE, MODULES.find((def) => def.id === PIERCING_CORE).price]);
  assert.equal(researched.counter(PIERCING_CORE).payload.price, core.price, 'the counter charges the catalog price the panel quoted');

  // A copy already in the hold: the row offers that copy, never a second purchase.
  const owned = pilot({ nodes: [SWARM_RANK_BOUNCE_ID], ticket: true });
  assert.equal(owned.counter(BANK_SHOT).event, 'module:purchased', 'bought to the hold: no slot named');
  assert.equal(owned.row(SWARM_RANK_BOUNCE_ID).buy.text, 'Fit Bank Shot free');
  assert.match(owned.row(SWARM_RANK_BOUNCE_ID).buy.label, /Bank Shot free/);

  // That copy on a purse too short for a second: the copy is the pilot's already. The counter's
  // own row would ask for the price again; the card offers the fit and names neither a price
  // nor a shortfall. (The purse is the pilot's own progress, given, as above.)
  const ownedAndShort = pilot({ nodes: [SWARM_RANK_BOUNCE_ID], ticket: true });
  assert.equal(ownedAndShort.counter(BANK_SHOT).event, 'module:purchased', 'bought to the hold first');
  ownedAndShort.state.player.credits = 500;
  const spare = ownedAndShort.row(SWARM_RANK_BOUNCE_ID);
  assert.deepEqual([spare.price, spare.note, spare.buy && spare.buy.text], [null, null, 'Fit Bank Shot free'],
    'a held rig is something to fit, never a price to find');

  // A long build. The card that lists ahead of the gun cards is flown and bought nowhere
  // (b3be7709b5 folded Overclock into Rapid Fire 2, leaving Chain Reactor alone ahead).
  const order = swarmRankCardIds();
  const ahead = order.slice(0, order.indexOf(SWARM_RANK_SHOT_ID));
  assert.ok(ahead.length >= 1, 'the premise: a card lists ahead of the gun cards');
  const wideNodes = [...ahead, SWARM_RANK_SHOT_ID, SWARM_RANK_SHOT_ID, SWARM_RANK_BOUNCE_ID, SWARM_RANK_PIERCE_ID];
  const wide = pilot({ nodes: wideNodes, ticket: true, researched: ['tech_attack_topology'], credits: 20000 });
  assert.deepEqual(fittedRanksModel(wide.state, wide.hull).best.rows.map((entry) => entry.id),
    [...ahead, SWARM_RANK_SHOT_ID, SWARM_RANK_BOUNCE_ID, SWARM_RANK_PIERCE_ID], 'the flown cards, in card order');
  for (const [id, defId] of [[SWARM_RANK_SHOT_ID, RIG], [SWARM_RANK_BOUNCE_ID, BANK_SHOT], [SWARM_RANK_PIERCE_ID, PIERCING_CORE]]) {
    assert.equal(wide.row(id).buy?.defId, defId, 'the counter sells that card here');
  }

  // A berth with no outfitting bay — every station but Helios. The counter's keys are all dark
  // there, whatever the research and the purse, so no card is a key: the row carries the
  // counter's own reason instead. (The same pilot could buy Bank Shot outright back at Helios.)
  const darkBay = pilot({ ticket: true, researched: ['tech_ricochet_ballistics'], credits: 20000 });
  assert.equal(darkBay.row(SWARM_RANK_BOUNCE_ID).buy?.defId, BANK_SHOT, 'the premise: at Helios the key stands');
  darkBay.state.ui.dockedStationId = 'station_ceres';
  const dark = darkBay.row(SWARM_RANK_BOUNCE_ID);
  assert.deepEqual([dark.price, dark.note, dark.buy], [null, 'no outfitting bay at this station', null],
    'a berth with no bay offers no key, and says so in the counter\'s words');

  // The berth hull's one utility slot already carries Twin Mount I (the counter sold it there).
  // One more copy has nowhere to go, so the card does not offer it.
  const stacked = pilot({ nodes: [SWARM_RANK_SHOT_ID, SWARM_RANK_SHOT_ID], fitUtility: RIG });
  assert.deepEqual([stacked.row(SWARM_RANK_SHOT_ID).note, stacked.row(SWARM_RANK_SHOT_ID).buy],
    ['no free utility slot', null], 'a rig every utility slot already carries is not a key');

  // With the research that opens the rank-two rig, that rig is the way to one more rank here: it
  // replaces the rank-one rig. The key names that slot, where the counter offers the replace.
  const researchedStack = pilot({ nodes: [SWARM_RANK_SHOT_ID, SWARM_RANK_SHOT_ID], researched: ['tech_attack_topology'], credits: 20000, fitUtility: RIG });
  const nextRank = researchedStack.row(SWARM_RANK_SHOT_ID);
  assert.deepEqual([nextRank.held, nextRank.defId, nextRank.price], [1, TWIN_MOUNT, 12000],
    'the next rank up is the rank-two rig, at its price');
  assert.equal(researchedStack.hull.fittings[nextRank.buy.slotIndex], RIG,
    'the key opens the slot that carries the rank-one rig, the one the counter would replace');
  // (The counter's own charge, on a twin of that pilot: a sale leaves a copy in the hold, and
  // the block below reads this one before any.)
  assert.equal(pilot({ researched: ['tech_attack_topology'], credits: 20000 }).counter(TWIN_MOUNT).payload.price, 12000,
    'the counter charges what the key quotes');

  // The slot carrying the rank-two rig instead: a rank-one rig in its place would lower the rank,
  // so it is never offered as one more — not for sale, and not from the hold.
  const taller = pilot({ nodes: [SWARM_RANK_SHOT_ID, SWARM_RANK_SHOT_ID, SWARM_RANK_SHOT_ID], researched: ['tech_attack_topology'], credits: 20000, fitUtility: TWIN_MOUNT });
  assert.equal(taller.row(SWARM_RANK_SHOT_ID).held, 2, 'the premise: the rank-two rig is on the hull');
  assert.equal(taller.counter(RIG).event, 'module:purchased', 'a rank-one copy bought to the hold');
  assert.deepEqual([taller.row(SWARM_RANK_SHOT_ID).buy, taller.row(SWARM_RANK_SHOT_ID).note],
    [null, 'no free utility slot'], 'never a key that would lower the rank');

  // The hold carrying the rank-two rig (bought to the hold): that copy is the way to one more
  // rank, before any purchase, and the card names it — never the cheaper rig that is for sale.
  const heldTall = pilot({ nodes: [SWARM_RANK_SHOT_ID, SWARM_RANK_SHOT_ID], researched: ['tech_attack_topology'], credits: 20000 });
  assert.equal(heldTall.counter(TWIN_MOUNT).event, 'module:purchased', 'the rank-two rig bought to the hold');
  const fromHold = heldTall.row(SWARM_RANK_SHOT_ID);
  assert.deepEqual([fromHold.price, fromHold.note, fromHold.buy && fromHold.buy.text],
    [null, null, 'Fit Twin Mount free'], 'a rig already held is the way to one more rank, whatever else is for sale');

  // The block's words, read off the nodes a browser would lay out.
  const previousDocument = globalThis.document;
  globalThis.document = fakeDom();
  try {
    // What the block says, in reading order: each node's own text, then its children's. (A kit
    // row's subtitle is a block of its own under the title; a node's textContent glues them.)
    const words = (node) => {
      const kids = node.children.map(words).filter(Boolean).join(' ');
      const whole = node.textContent || '';
      const own = whole.slice(0, whole.length - node.children.reduce((n, c) => n + (c.textContent || '').length, 0));
      return [own, kids].filter(Boolean).join(' ');
    };
    // No opener is a hull with no utility slot: nothing can be opened, so nothing is a control.
    const blockFor = (who, open = null) => bestSwarmRunBlock(fittedRanksModel(who.state, who.hull).best, open);
    const ofTag = (node, tag) => findAll(node, (n) => n.tagName === tag);

    const lockedBlock = blockFor(locked);
    assert.match(words(lockedBlock), /Bounce rank 2 flown · none held · needs research/,
      'the row says what the counter says, in the counter\'s reason');
    assert.doesNotMatch(words(lockedBlock), /Not stocked here|Pilot Tree/,
      'no invented status, and no pointer to a tree that does not sell the rank');
    assert.equal(ofTag(lockedBlock, 'button').length, 0, 'nothing to press while the counter refuses');
    assert.match(words(blockFor(swarmOnly)), /Strong Mind rank 2 flown · none held · Swarm only/);
    // A card the counter sells carries no reason after its status — seen on screen as "Swarm
    // only" printed above its own buy key, which is a lie.
    const forSale = pilot({ ticket: true, freeUtility: true });
    const forSaleBlock = blockFor(forSale, () => {});
    assert.match(words(forSaleBlock), /Bounce rank 2 flown · none held Buy Bank Shot/, 'status, then its key, naming the rig');
    assert.equal(forSale.row(SWARM_RANK_BOUNCE_ID).note, null, 'a card with a key carries no reason');
    const controls = ofTag(forSaleBlock, 'button');
    assert.equal(controls.length, 1, 'an affordable card is one control');
    assert.equal(controls[0].textContent, 'Buy Bank Shot · 1,500 cr');
    assert.equal(controls[0].getAttribute('aria-label'), 'Buy one more Bounce rank: Bank Shot for 1,500 cr',
      'the control says the card, the rig and the price in words');
    // The counter has since sold that pilot the rig (above, to the hold): the row now offers the
    // copy they own, never a second purchase.
    const heldCopy = ofTag(blockFor(afterTicket, () => {}), 'button');
    assert.equal(heldCopy.length, 1);
    assert.equal(heldCopy[0].textContent, 'Fit Bank Shot free');
    assert.equal(heldCopy[0].getAttribute('aria-label'), 'Fit Bank Shot free for one more Bounce rank');
    // The key opens the counter on the slot its rig would take, and hands it that rig to lead
    // with: the player lands on its row, not the first of the list.
    const opened = [];
    ofTag(blockFor(afterTicket, (slotIndex, defId) => opened.push([slotIndex, defId])), 'button')[0].click();
    assert.deepEqual(opened, [[priced.buy.slotIndex, BANK_SHOT]], 'one press: that slot, that rig');
    // A held copy on a short purse is still something to fit: one control, and no shortfall in words.
    const spareBlock = blockFor(ownedAndShort, () => {});
    assert.deepEqual(ofTag(spareBlock, 'button').map((n) => n.textContent), ['Fit Bank Shot free']);
    assert.doesNotMatch(words(spareBlock), /need|cr\b/i, 'no price and no shortfall on a card the pilot owns');

    // A berth with no outfitting bay, and a hull whose every utility slot carries the rig: each
    // says why in its row, and offers nothing to press.
    const darkBlock = blockFor(darkBay, () => {});
    assert.match(words(darkBlock), /Bounce rank 2 flown · none held · no outfitting bay at this station/,
      'the counter\'s own reason, read on after the status');
    assert.equal(ofTag(darkBlock, 'button').length, 0, 'nothing to press at a berth with no bay');
    assert.match(words(blockFor(stacked, () => {})), /\+1 Shot rank 2 flown · 1 held · no free utility slot/);
    assert.equal(ofTag(blockFor(stacked, () => {}), 'button').length, 0, 'nothing to press for a copy that cannot be fitted');
    // With the rank-two rig researched, the same card carries its key.
    assert.match(words(blockFor(researchedStack, () => {})), /\+1 Shot rank 2 flown · 1 held Buy Twin Mount · 12,000 cr/);

    // The long build: every card the counter sells keeps its key, and the three of them lead
    // the list. (b3be7709b5 folded Overclock away, so the four flown cards all list.)
    const wideBlock = blockFor(wide, () => {});
    assert.deepEqual(ofTag(wideBlock, 'button').map((n) => n.textContent),
      ['Buy Twin Mount I · 1,200 cr', 'Buy Bank Shot · 1,500 cr', 'Buy Piercing Core · 14,000 cr'],
      'every card the counter sells has its key');
    const listed = ofTag(wideBlock, 'li');
    const status = (li) => ofTag(li, 'span').at(-1).textContent;
    assert.equal(listed.length, 4, 'every flown card lists');
    assert.ok(listed.slice(0, 3).every((li) => /^rank \d+ flown · (none held|\d+ held)$/.test(status(li))),
      'the three cards with keys lead, each carrying no reason');
    assert.match(status(listed[3]), / · Swarm only$/, 'a card bought nowhere follows');

    // However many cards carry a key, the cap trims only what follows them. (Four gun cards
    // exist today; the block's rule does not lean on that count.)
    const keyed = { name: 'Gunline', score: 1, complete: false, rows: ['a', 'b', 'c', 'd', 'e', 'f'].map((id, i) => ({
      id, name: `Card ${id}`, rank: 1, held: 0, defId: id, price: null, note: i < 5 ? null : 'Swarm only',
      buy: i < 5 ? { defId: id, slotIndex: 0, text: `Buy rig ${id}`, label: `Buy rig ${id}` } : null,
    })) };
    const keyedBlock = bestSwarmRunBlock(keyed, () => {});
    assert.equal(ofTag(keyedBlock, 'button').length, 5, 'five keys: the cap drops none');
    assert.match(words(keyedBlock), /and 1 more card/, 'and still counts the rest');

    // Fully held: every flown rank already on the pilot record — one honest line, no bare list.
    // The ranks ride every hull rather than sitting on one, so the line claims no hull.
    const held = pilot({ ticket: true });
    held.state.player.pilot = { ...(held.state.player.pilot || {}), fitted: { [SWARM_RANK_BOUNCE_ID]: 2 } };
    const heldModel = fittedRanksModel(held.state, held.hull);
    assert.deepEqual([heldModel.best.rows, heldModel.best.complete], [[], true], 'nothing is left to buy');
    assert.match(words(blockFor(held)), /Every rank of Gunline is already fitted\./, 'the block says the build is complete');
    assert.equal(ofTag(blockFor(held), 'ul').length, 0, 'no empty list under the heading');

    // The common first run: ended before the first hand, so a name and no ranked card. Static
    // says that name at the first dock, so the rig screen lists it too — with nothing under it.
    const bare = createGameState(SEED);
    bare.ui.docked = true;
    bare.ui.dockedStationId = 'station_helios';
    bare.run = { kind: 'survival', pilot: { nodes: [] } };
    assert.equal(recordSwarmBuild(bare, createBus(),
      { ruleset: SWARM_RULESET, outcome: 'defeat', score: 12, buildName: 'Starter loadout' }), true,
      'the settle writer records the run');
    const bareModel = fittedRanksModel(bare, held.hull);
    assert.deepEqual([bareModel.best.name, bareModel.best.rows, bareModel.best.complete], ['Starter loadout', [], false]);
    const bareBlock = bestSwarmRunBlock(bareModel.best, null);
    assert.match(words(bareBlock), /Best Swarm run · Starter loadout · score 12/, 'the earned name is on the rig screen');
    assert.equal(findAll(bareBlock, (n) => n.tagName === 'ul' || hasClass(n, 'sx-rig-fit__complete')).length, 0,
      'nothing to list, and nothing claimed complete');

    // A record saved before ranks rode it: its name is the whole listing, the same way.
    const oldRecord = pilot({ ticket: true });
    oldRecord.state.settings.bestSwarmBuild = { name: 'Gunline', score: 40, pending: false };
    const oldModel = fittedRanksModel(oldRecord.state, oldRecord.hull);
    assert.deepEqual([oldModel.best.name, oldModel.best.rows, oldModel.best.complete], ['Gunline', [], false]);
  } finally {
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
  }
});

// The record keeps the best score. A run that only ties it takes the record where the older one
// carries no ranks of its own — a profile saved before ranks rode it — so the rig screen has a
// build it can price; a tie with no ranks of its own leaves a record that has them alone.
// Stand-in, named as above: settled runs' shapes handed to the live settle writer.
test('a run that only ties the best score takes the record from a best that carries no ranks', () => {
  const state = createGameState(SEED);
  const bus = createBus();
  const settle = (nodes, score, buildName) => {
    state.run = { kind: 'survival', pilot: { nodes } };
    recordSwarmBuild(state, bus, { ruleset: SWARM_RULESET, outcome: 'defeat', score, buildName });
    return state.settings.bestSwarmBuild;
  };
  const bare = settle([], 900, 'Starter loadout');
  assert.deepEqual([bare.name, bare.score, bare.ranks], ['Starter loadout', 900, {}], 'the premise: a rankless best');
  assert.deepEqual(settle([SWARM_RANK_SHOT_ID], 800), bare, 'a worse run never takes the record, ranks or no ranks');
  const tied = settle([SWARM_RANK_SHOT_ID], 900);
  assert.deepEqual([tied.name, tied.score, tied.ranks], ['Gunline', 900, { [SWARM_RANK_SHOT_ID]: 1 }],
    'a tie that carries ranks takes a rankless record');
  assert.deepEqual(settle([], 900, 'Starter loadout'), tied, 'a rankless tie leaves a record that has them alone');
  const better = settle([SWARM_RANK_MIND_ID], 901);
  assert.deepEqual([better.name, better.score, better.ranks], ['Mindful', 901, { [SWARM_RANK_MIND_ID]: 1 }],
    'a better run still takes it');
});

test('a profile saved before the ranks rode the record loads with no ranks and keeps its name', () => {
  const old = { name: 'Gunline', score: 40, pending: false };
  assert.deepEqual(applyFirstHourDefaults('profile', { bestSwarmBuild: old }).bestSwarmBuild,
    { ...old, ranks: {} }, 'the old shape gains the empty ranks map');
  const read = readProfileSettings({ getItem: () => JSON.stringify({ settings: { bestSwarmBuild: old } }) }).bestSwarmBuild;
  assert.equal(read.name, 'Gunline');
  assert.deepEqual(read.ranks, {});
});

// The record's whole life through its real carriers: written at a settle, persisted by the save
// system on the settle's own `settings:changed`, read back at a relaunch by the boot's profile
// merge, and priced by the rig screen off that. Stand-in, named as above: the settled run's shape
// handed to the live settle writer.
test('the record keeps its ranks on disk and a relaunch prices the same build', () => {
  // cdcb81d3ba: profile storage is the installed player-profile port view, not localStorage.
  const storage = installPlayerProfile({ rows: {}, port: { postMessage() {}, addEventListener() {} } });
  const previous = globalThis.localStorage;
  globalThis.localStorage = storage;
  let sim = null;
  try {
    sim = createSimulation({ seed: SEED, systems: [save] });
    sim.state.run = { kind: 'survival', pilot: { nodes: [SWARM_RANK_SHOT_ID, SWARM_RANK_BOUNCE_ID] } };
    assert.equal(recordSwarmBuild(sim.state, sim.bus, { ruleset: SWARM_RULESET, outcome: 'defeat', score: 1840 }), true);
    assert.deepEqual(readProfileSettings(storage).bestSwarmBuild,
      { name: 'Gunline', score: 1840, ranks: { [SWARM_RANK_SHOT_ID]: 1, [SWARM_RANK_BOUNCE_ID]: 1 }, pending: true },
      'the profile on disk carries the build and its ranks');

    const relaunched = createGameState(SEED + 1);
    assert.equal(bootstrapProfileSettingsBeforeRegistry(relaunched, storage), true, 'the boot applies the stored profile');
    relaunched.ui.docked = true;
    relaunched.ui.dockedStationId = 'station_helios';
    const best = fittedRanksModel(relaunched, { defId: HULL, fittings: [] }).best;
    assert.equal(best.name, 'Gunline');
    assert.deepEqual(best.rows.map((row) => [row.id, row.rank, row.price]),
      [[SWARM_RANK_SHOT_ID, 1, 1200], [SWARM_RANK_BOUNCE_ID, 1, null]],
      'after the relaunch the rig screen lists both cards of the build');
  } finally {
    sim?.dispose?.();
    if (previous === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = previous;
  }
});
