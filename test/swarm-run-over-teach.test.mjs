import assert from 'node:assert/strict';
import test from 'node:test';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { runSession } from '../src/systems/runSession.js';
import { survivalResults } from '../src/systems/survivalResults.js';
import { createCircuitState } from '../src/systems/survivalCircuit.js';
import { noteSwarmPilotAction } from '../src/systems/swarmSafety.js';
import { crucibleResultsScreen } from '../src/ui/screens/crucible.js';
import { swarmPlaySetup, requestCrucibleRun } from '../src/ui/crucibleLaunch.js';
import { installDom } from './helpers/mini-dom.mjs';
import { ENEMY_JOB_WORDS } from '../src/data/enemyJobs.js';
import { swarmCourseFor } from '../src/data/swarmCourse.js';
import { buildDefeatReceipt } from '../src/combat/playerDefeat.js';
import { stuntGrammar } from '../src/systems/stuntGrammar.js';
import { EVIDENCE_REVISION } from '../src/combat/stuntEvidence.js';
import { addCargo } from '../src/systems/cargo.js';
import { applyFragileCargoImpact } from '../src/systems/fragileCargo.js';
import { killcamRecorder, decodeKillcamTape, killcamPlaybackTime, takeKillcamTape } from '../src/sim/killcamTape.js';
import { ships } from '../src/systems/ships.js';
import { economy } from '../src/systems/economy.js';
import { loadCrucibleMeta, resetCrucibleMetaForTests, saveCrucibleMeta, settleCrucibleRun } from '../src/systems/survivalRecords.js';
import { SWARM_AFFIXES } from '../src/data/swarmThreats.js';
import { bestMomentFor } from '../src/systems/survivalResults.js';
import { runOverBestMomentLine, runOverIsNewPilot } from '../src/ui/screens/crucible.js';
import { SWARM_RANK_BOUNCE_ID as BOUNCE, SWARM_RANK_SHOT_ID as SHOT, SWARM_RANK_FLAME_ID as FLAME,
  SWARM_RANK_PIERCE_ID as PIERCE, SWARM_RANK_MIND_ID as MIND } from '../src/data/swarmRanks.js';
import { adventureRigLead, migrateCrossover } from '../src/data/swarmCrossover.js';
import { ADVENTURE_HOUR_ONE_OFFERS, resolveAdventureRankRoute } from '../src/data/pilotAdventure.js';
import { MODULES } from '../src/data/modules.js';
import { STATION_BY_ID } from '../src/data/sectors.js';
import { techDisplayName } from '../src/data/tech.js';
import { fittedRanksModel, bestSwarmRunBlock } from '../src/ui/station/screens/shipworks.js';
import { openGalaxyMap, peekMapOpenIntent } from '../src/ui/mapAuthority.js';
import { RUN_OVER_VERDICTS } from '../src/data/runOverVerdicts.js';

// Membership, not one line: this run dies about 12 s in, so the brief list may apply.
const ANY_VERDICT = new Set(Object.values(RUN_OVER_VERDICTS).flat());

function pit(t, wave = 5) {
  const state = createGameState(4252591);
  const bus = createBus();
  const results = Object.create(survivalResults);
  const ctx = { state, bus, helpers: {}, registry: { get: k => k === 'survivalResults' ? results : null } };
  for (const [i, type] of [null, 'wasp_swarmer', 'corsair_raider', 'lancer_sniper'].entries()) {
    const ship = { id: i + 1, alive: true, pos: { x: i * 50, z: 0 }, vel: { x: 0, z: 0 },
      type: 'ship', data: { lootTableId: type }, team: i ? 2 : 1 };
    state.entities.set(ship.id, ship);
    state.entityList.push(ship);
  }
  state.playerId = 1;
  state.nextEntityId = 5;
  const grammar = Object.create(stuntGrammar);
  for (const owner of [Object.create(runSession), grammar, killcamRecorder, results]) owner.init(ctx);
  t.after(() => { grammar.destroy(); killcamRecorder.destroy(); results.destroy(); bus.clear(); });
  const setup = swarmPlaySetup({ seed: 4252591, arenaId: 'helios_core' });
  assert.equal(requestCrucibleRun(bus, setup, setup.ruleset), true);
  bus.emit('run:beginRequested', { kind: 'survival', ruleset: 'swarm', seed: 4252591, arenaId: 'helios_core' });
  let from = 'loadout';
  for (const next of ['arena_intro', 'wave_intro', 'active']) {
    bus.emit('run:transitionRequested', { expectedPhase: from, nextPhase: next, reason: 'test', tick: 0 });
    from = next;
  }
  state.run.wave = wave;
  bus.emit('run:waveStarted', { wave });
  noteSwarmPilotAction(state);
  function die() {
    bus.emit('player:death', buildDefeatReceipt(state, state.entities.get(1), 4));
    return results.lastResult();
  }
  function mount(screen = Object.create(crucibleResultsScreen)) {
    const { document, restore } = installDom();
    const root = document.body.appendChild(document.createElement('div'));
    state.ui.screenStack = ['crucibleResults'];
    ctx.screenManager = { syncVisibility() { state.ui.stageRequest = screen.stage(ctx); } };
    screen.mount(root, ctx);
    t.after(() => { screen.dispose(); restore(); });
    return root;
  }
  return { state, bus, results, die, mount, ctx };
}

// Feed the grammar the actual collision receipt shape. No fabricated results, verbs or tape.
function throwShip({ state, bus }, start = 90) {
  const reference = { cruise: 100, mass: 16, hull: 100, radius: 6, length: 12 };
  const path = { rootId: 'rope', sourceId: 2, targetId: 3, sourceLife: 'a', targetLife: 'b',
    tick: 160, edges: 1, closingSpeed: 80, usefulDeltaV: 140, momentum: 640 };
  const root = { id: 'rope', actorId: 1, sourceId: 2, sourceLife: 'a', tick: 100, kind: 'constraint',
    sourceType: 'ship', sourceHostile: true, sourceDeathTick: null, reference, playerMass: 18,
    before: { x: 0, z: 100 }, after: { x: 100, z: 0 }, dv: { x: 100, z: -100 },
    constraint: { id: 'rope', loadedTicks: 30, sweep: 90, attached: false, displacement: 40 },
    release: { id: 'let-go', tick: 120, reason: 'tether_cut' },
    nodes: [{ kind: 'constraint', entityId: 2, tick: 100 },
      { kind: 'release', entityId: 2, tick: 120, reason: 'tether_cut' },
      { kind: 'contact', sourceId: 2, targetId: 4, tick: 140 },
      { kind: 'contact', ...path }] };
  for (state.tick = start; state.tick <= 176; state.tick += 2) {
    state.entities.get(2).pos.x = state.tick - 60;
    if (state.tick === 160) {
      bus.emit('combat:collisionConsequence', { tick: 160, targetId: 3, targetHostile: true,
        damageApplied: true, targetKilled: true, hullDamage: 100, targetHullMax: 100, surface: 'craft',
        victimLife: { lifeId: 'b', threatClass: 'fodder', dead: true },
        stuntEvidence: { revision: EVIDENCE_REVISION, root, path,
          contact: { aId: 2, bId: 3, aRef: reference, bRef: reference } } });
      state.entities.get(3).alive = false;
      bus.emit('entity:killed', { id: 3, killerId: 1, cause: 'ship_collision' });
    }
    killcamRecorder.update(1 / 60, state);
  }
}

test('a posthumous champion names its affix, a plain Lancer names its counter, and Foundry previews the next room', t => {
  const first = pit(t);
  const plain = first.die();
  assert.equal(plain.teach.killerAnswer, ENEMY_JOB_WORDS.reach.answer);
  assert.ok(plain.teach.nextRound.includes(swarmCourseFor(6, 'helios_core').name));
  assert.equal(plain.cargoShattered, undefined);
  assert.equal(plain.highlight, undefined);
  const second = pit(t);
  second.state.entities.get(4).data.swarmAffix = 'shielded';
  second.bus.emit('entity:killed', { id: 4, killerId: 1 });
  second.state.entities.delete(4);
  assert.equal(second.die().teach.killerAnswer,
    'Shielded: frost answers it. Pop it, or leave it and shoot what is behind it.');
});

test('Run Over keeps only the lethal branch, shows actual shattered freight and replays its recorded throw without paying twice', t => {
  const game = pit(t, 3);
  const { state, bus, results } = game;
  addCargo(state, 'cmdty_crystal_silica', 20);
  const loss = applyFragileCargoImpact(state, { playerInvolved: true, playerDeltaV: 500, simTime: 12 }, { bus });
  assert.ok(loss.totalShatteredQty > 0);
  throwShip(game);
  const result = game.die();
  seedLifetimeRuns(4);
  assert.deepEqual(result.bestMoment.bodyIds, [3, 2]);
  assert.equal(result.cargoShattered, loss.totalShatteredQty);
  const root = game.mount();
  assert.match(root.textContent, /You → Wasp Swarmer → Corsair Raider · Roped\. Released\. Crushed\./);
  assert.match(root.textContent, /Cargo lost/);
  // No shop pitch on a death screen, and the game's own spray tag (never a portrait) sprays in.
  assert.equal(root.querySelector('.sf-runover__bridge'), null);
  // The verdict alone: the round is the plate's big figure, never said again in the line.
  // Membership, not one pinned line: any verdict from any list may follow "Run over".
  const text = root.textContent;
  assert.ok([...ANY_VERDICT].some(v => text.includes('Run over' + v)), text);
  const tag = root.querySelector('.sf-mark--death');
  assert.ok(tag && tag.className.includes('sf-mark--spray'), 'the smiley sprays in on a death');
  assert.equal(root.querySelector('.sf-runover__answer').textContent, result.teach.killerAnswer);
  assert.equal(root.querySelector('.sf-runover__next').textContent, result.teach.nextRound);
  const replay = root.querySelector('.sf-runover__replay');
  assert.ok(replay);
  replay.click();
  assert.equal(state.ui.stageRequest?.scene, 'crucible-killcam');
  const film = decodeKillcamTape(takeKillcamTape());
  assert.equal(film.ships.length, 3);
  assert.equal(film.ships.find(s => s.ship.visual === 'wasp_swarmer').poseAt(10).x, 40);
  replay.click();
  assert.equal(state.ui.stageRequest, null);
  assert.deepEqual(results.lastResult(), result);
  replay.click();
  let launches = 0;
  bus.on('game:new', () => launches++);
  root.querySelector('.sf-runover__again').click();
  assert.equal(launches, 1);
  assert.equal(state.ui.stageRequest, null);
  assert.equal(root.hidden, true);
});

test('a truncated recording keeps the named throw, with no replay action', t => {
  const game = pit(t);
  throwShip(game, 136);
  const result = game.die();
  assert.equal(result.bestMoment.kind, 'relay');
  assert.equal(result.highlight, undefined);
  assert.equal(game.mount().querySelector('.sf-runover__replay'), null);
});

for (const circuit of [false, true]) {
  test(`a ${circuit ? 'Circuit' : 'round 30'} win stages the named carom on demand, then restores the plate`, t => {
    const game = pit(t, 30);
    const { state, bus, results } = game;
    if (circuit) state.run.telemetry.circuit = createCircuitState('helios_core');
    throwShip(game);
    state.run.phase = 'victory';
    bus.emit('run:transitioned', { phase: 'victory' });
    const result = results.lastResult();
    assert.equal(Boolean(result.circuit), circuit);
    const screen = Object.create(crucibleResultsScreen);
    const root = game.mount(screen);
    assert.equal(screen.stage(game.ctx), null, 'no unrelated tail plays before Replay');
    assert.match(root.textContent, /You → Wasp Swarmer → Corsair Raider/);
    const button = root.querySelector(circuit ? '.sf-crres__replay' : '.sf-runover__replay');
    assert.equal(button.textContent, 'Replay');
    button.click();
    assert.equal(state.ui.stageRequest?.scene, 'crucible-killcam');
    // lastResult() returns a structured clone, as does the worker boundary.
    assert.deepEqual(takeKillcamTape(), result.highlight);
    assert.equal(decodeKillcamTape(takeKillcamTape()).ships.length, 3);
    killcamPlaybackTime(decodeKillcamTape(result.highlight).seconds);
    screen.refresh(game.ctx);
    assert.equal(state.ui.stageRequest, null);
    assert.equal(button.textContent, 'Replay');
    button.click();
    assert.equal(killcamPlaybackTime(), 0, 'watching again rewinds the same incident');
    button.click();
    assert.equal(state.ui.stageRequest, null);
    assert.equal(button.textContent, 'Replay');
    if (!circuit) {
      let resumed = 0;
      bus.on('run:swarmDeepRequested', () => resumed++);
      button.click();
      root.querySelector('.sf-runover__again').click();
      assert.equal(resumed, 1);
      assert.equal(state.ui.stageRequest, null);
    }
  });
}

// ---- The Adventure lead: a demonstrated trick names the shelf that sells its fitting. ----

const HELIOS = 'station_helios';
const SHELF_PRICE = ADVENTURE_HOUR_ONE_OFFERS.bankShot[HELIOS].price;

/** A live Swarm run holding Bounce. `landed` fires the event a real ricochet emits. */
function bouncePit(t, { landed = true } = {}) {
  resetCrucibleMetaForTests();
  t.after(resetCrucibleMetaForTests);
  const game = pit(t);
  game.state.run.pilot.nodes.push(BOUNCE);
  if (landed) game.bus.emit('projectile:bounced', { ownerId: game.state.playerId, projectileId: 91, targetId: 4 });
  const realDie = game.die;
  game.die = () => { const result = realDie(); seedLifetimeRuns(4); return result; };
  return game;
}

/** Set the lifetime Swarm run count the plate reads, preserving the rest of the profile. */
function seedLifetimeRuns(runs) {
  const profile = loadCrucibleMeta();
  profile.records.lifetime.runs = runs;
  saveCrucibleMeta(profile);
}

/** Leave the run and dock a fresh Adventure pilot, on the real economy and ships owners. */
function adventure({ state, bus, ctx }, { stationId = HELIOS, credits = 5000 } = {}) {
  const registry = ctx.registry;
  ctx.registry = { get: key => (key === 'economy' ? economy : registry.get(key)) };
  if (state.run?.phase === 'ended') {
    bus.emit('run:transitionRequested', { expectedPhase: 'ended', nextPhase: 'inactive', reason: 'left', tick: 35 });
  }
  // The pit's stand-in hull has no flight body for ships.js to refit.
  state.entityList = state.entityList.filter(row => row.id !== state.playerId);
  state.entities.delete(state.playerId);
  economy.init(ctx);
  ships.init(ctx);
  economy.newGame();
  ships.newGame();
  state.player.credits = credits;
  const dock = id => { state.ui.docked = !!id; state.ui.dockedStationId = id; };
  dock(stationId);
  const hull = () => state.player.ownedShips[state.player.activeShipIndex];
  return { state, bus, dock, hull, lead: () => fittedRanksModel(state, hull()).lead };
}

/** The Round-10 milestone through the settlement that writes the shared ledger. */
const clearRoundTen = () => settleCrucibleRun({
  result: { outcome: 'defeat', ruleset: 'swarm', wavesCleared: 10, deepestWave: 11 },
  run: { kind: 'survival', ruleset: 'swarm', wave: 11 },
});
// missions.js advances this bag when a starter ticket settles; that owner needs the whole mission
// stack, so the tests place its record (as inherit-route does).
const settleFirstTicket = state => { state.missions.starterJobStep = { starter_hitch: 1 }; };

for (const [id, event, name, guide] of [
  [BOUNCE, 'projectile:bounced', 'Bounce', 'Bank Shot · 1,500 cr · after ticket 47-A · Helios Shipworks → Utility'],
  [PIERCE, 'projectile:pierced', 'Pierce', 'Piercing Core · 14,000 cr · Research Combat Basics → Attack angles · Shipworks → Utility'],
]) {
  test(`a first-run ${name} hit shows the permanent route and pins the actual rig without granting it`, t => {
    resetCrucibleMetaForTests();
    t.after(resetCrucibleMetaForTests);
    const game = pit(t, 1);
    const { state, bus } = game;
    const enter = nextPhase => bus.emit('run:transitionRequested', {
      expectedPhase: state.run.phase, nextPhase, reason: 'test', tick: state.tick,
    });
    enter('draft');
    state.run.pilot.banked = 1;
    state.run.pilot.offer = { cards: [id, SHOT, FLAME], rerolls: 0 };
    bus.emit('run:pilotCardRequested', { index: 0 });
    assert.ok(state.run.pilot.nodes.includes(id), 'the real draft owner accepted this pick');
    enter('wave_intro');
    enter('active');
    bus.emit(event, { ownerId: state.playerId, projectileId: 91, targetId: 4 });
    const result = game.die();
    assert.equal(result.witnessedRank, id);
    assert.equal(loadCrucibleMeta().records.lifetime.runs, 1);
    const root = game.mount();
    assert.equal(root.querySelector('.sf-runover__row--build'), null, 'no extra bookkeeping');
    assert.equal(root.querySelector('.sf-runover__answer').textContent, result.teach.killerAnswer);
    assert.equal(root.querySelector('.sf-runover__rig-lead').textContent, guide);
    const pin = root.querySelector('.sf-runover__bridge');
    assert.equal(pin.textContent, 'Pin ' + name + ' for Adventure');
    pin.click();
    assert.equal(loadCrucibleMeta().crossover.wantedRank, id);
    const pilot = adventure(game);
    const lead = pilot.lead();
    assert.equal(lead.name, 'Pinned from Swarm');
    assert.equal(lead.rows[0].id, id);
    assert.equal(lead.rows[0].buy, null, 'the actual gate still applies');
    assert.equal(state.player.credits, 5000);
    assert.ok(!state.player.moduleInventory.some(item => item.defId === lead.rows[0].defId));
    if (id === PIERCE) assert.match(lead.rows[0].route, /Research Attack angles/);
    else {
      state.story.flags.contract_47a_b0_delivered = true;
      assert.equal(pilot.lead().rows[0].buy.defId, 'mod_bank_shot');
      assert.equal(pilot.lead().rows[0].price, SHELF_PRICE);
    }
  });
}

test('a loss names the real seller under the pin, and one click pins or unpins', t => {
  const game = bouncePit(t);
  assert.equal(game.die().witnessedRank, BOUNCE);
  assert.deepEqual(loadCrucibleMeta().crossover.earned, {});
  const screen = Object.create(crucibleResultsScreen);
  const root = game.mount(screen);
  const line = root.querySelector('.sf-runover__rig-lead');
  assert.equal(line.textContent, 'Bank Shot · 1,500 cr · after ticket 47-A · Helios Shipworks → Utility');
  assert.doesNotMatch(root.textContent, /stocked now/, 'no milestone was earned');
  const pin = root.querySelector('.sf-runover__bridge');
  assert.equal(pin.tagName, 'BUTTON');
  assert.equal(pin.getAttribute('aria-describedby'), line.id);
  assert.match(pin.textContent, /^Pin Bounce/);
  assert.equal(pin.getAttribute('aria-pressed'), 'false');
  pin.focus();
  pin.click();
  assert.equal(root.ownerDocument.activeElement, pin, 'focus stays on the pin');
  assert.equal(loadCrucibleMeta().crossover.wantedRank, BOUNCE);
  assert.equal(pin.getAttribute('aria-pressed'), 'true');
  assert.match(pin.textContent, /^Unpin Bounce/);
  pin.click();
  assert.equal(loadCrucibleMeta().crossover.wantedRank, null);
  assert.equal(pin.getAttribute('aria-pressed'), 'false');
  assert.match(pin.textContent, /^Pin Bounce/);

  // The plate's Enter still belongs to Play again; a focused pin keeps its own native Enter.
  let launches = 0;
  game.bus.on('game:new', () => launches++);
  screen._runOverOpenedAt = -1e9;
  const enter = target => screen._runOverKey({ key: 'Enter', target, preventDefault() {}, stopPropagation() {} });
  enter(pin);
  assert.equal(launches, 0);
  enter(line);
  assert.equal(launches, 1);
});

test('a card that never landed gets no pin and no lead', t => {
  const game = bouncePit(t, { landed: false });
  assert.equal(game.die().witnessedRank, undefined);
  const root = game.mount();
  assert.equal(root.querySelector('.sf-runover__bridge'), null);
  assert.equal(root.querySelector('.sf-runover__rig-lead'), null);
});

test('a proven Round 10 says the shelf is stocked', t => {
  const game = bouncePit(t);
  clearRoundTen();
  game.die();
  assert.equal(game.mount().querySelector('.sf-runover__rig-lead').textContent,
    'Bank Shot · 1,500 cr · stocked now for clearing Round 10 · Helios Shipworks → Utility');
});

test('each rank leads to the part its shelf sells; a Swarm-only rank leads nowhere', () => {
  const lead = id => adventureRigLead(resolveAdventureRankRoute(id),
    { modules: MODULES, stations: STATION_BY_ID, techName: techDisplayName });
  const shot = lead(SHOT);
  assert.deepEqual([shot.rig.id, shot.price, shot.gate], ['mod_twin_mount_mk1', 1200, 'on the shelf now']);
  assert.deepEqual([lead(FLAME).stationId, lead(FLAME).gate.startsWith('Research ')], [HELIOS, true]);
  assert.deepEqual([lead(PIERCE).stationId, lead(PIERCE).seller], [null, null], 'no route names a seller');
  assert.equal(lead(MIND), null);
});

test('seen or pinned, Shipworks charts the seller and states what opens it without granting anything', t => {
  const game = bouncePit(t);
  game.die();
  const root = game.mount();
  const pilot = adventure(game, { stationId: 'station_ceres' });
  const seen = pilot.lead();
  assert.equal(seen.name, 'Seen in Swarm');
  assert.equal(seen.chart.stationId, HELIOS, 'a pin is not required to find the seller');
  root.querySelector('.sf-runover__bridge').click();
  const lead = pilot.lead();
  const [row] = lead.rows;
  assert.equal(lead.name, 'Pinned from Swarm');
  assert.match(row.name, /Bank Shot/);
  assert.equal(row.buy, null);
  assert.match(row.route, /^Helios Shipworks · 1,500 cr · settle your first ticket/);
  assert.match(row.route, /clear The Forge yard raid first, then The Cinder Sluice run/);
  const block = bestSwarmRunBlock(lead, () => assert.fail('nothing to buy here'), intent => openGalaxyMap(
    { state: game.state, screenManager: { pushScreen: () => true } }, intent));
  const buttons = block.querySelectorAll('button');
  assert.equal(buttons.length, 1);
  buttons[0].focus();
  assert.equal(block.ownerDocument.activeElement, buttons[0]);
  assert.equal(buttons[0].textContent, 'Show Helios Shipworks on chart');
  buttons[0].click();
  const intent = peekMapOpenIntent(game.state);
  assert.deepEqual([intent.stationId, intent.sectorId], [HELIOS, 'sector_helios_prime']);

  // At the seller, still locked: the same truth, no chart to where the pilot already is.
  pilot.dock(HELIOS);
  const here = pilot.lead();
  assert.equal(here.chart, null);
  assert.equal(here.rows[0].buy, null);
  assert.match(here.rows[0].route, /first ticket/);
  // Seeing, pinning and charting granted nothing.
  const { player } = game.state;
  assert.equal(player.credits, 5000);
  assert.deepEqual(player.pilot?.fitted ?? {}, {});
  assert.ok(!player.moduleInventory.some(item => item.defId === 'mod_bank_shot'));
  assert.ok(!pilot.hull().fittings.includes('mod_bank_shot'));
  assert.deepEqual(loadCrucibleMeta().crossover.earned, {});
});

test('the earned shelf sells once at the offer price, then the lead reads Owned and Fitted through an undock', t => {
  const game = bouncePit(t);
  game.die();
  game.mount();
  clearRoundTen();
  const pilot = adventure(game);
  const { state, bus } = pilot;
  const stocked = pilot.lead();
  const { buy, price, status } = stocked.rows[0];
  assert.deepEqual([status, price, stocked.chart], ['Stocked', SHELF_PRICE, null]);
  const opened = [];
  const [key] = bestSwarmRunBlock(stocked, (...args) => opened.push(args), () => {}).querySelectorAll('button');
  assert.equal(key.textContent, 'Buy Bank Shot · 1,500 cr');
  key.click();
  assert.deepEqual(opened, [[buy.slotIndex, 'mod_bank_shot']], 'the key opens the counter; it does not buy');
  assert.equal(state.player.credits, 5000);
  bus.emit('ui:buyModule', { defId: buy.defId });
  assert.equal(state.player.credits, 5000 - SHELF_PRICE);

  const owned = pilot.lead();
  assert.match(owned.rows[0].status, /^Owned/);
  assert.equal(owned.rows[0].buy.text, 'Fit Bank Shot free');
  assert.deepEqual([owned.rows[0].price, owned.rows[0].route, owned.chart], [null, null, null]);
  pilot.dock('station_ceres');
  assert.equal(pilot.lead().chart, null, 'an owned part needs no seller');
  assert.equal(pilot.lead().rows[0].route, null);
  pilot.dock(HELIOS);

  const item = state.player.moduleInventory.find(row => row.defId === 'mod_bank_shot');
  bus.emit('ui:fitModule', { instanceId: item.instanceId, shipIndex: state.player.activeShipIndex,
    slotIndex: owned.rows[0].buy.slotIndex });
  pilot.dock(null);
  bus.emit('dock:undocked', { stationId: HELIOS });
  const fitted = pilot.lead();
  assert.match(fitted.rows[0].status, /^Fitted.*rank 1/);
  assert.deepEqual([fitted.rows[0].buy, fitted.rows[0].route, fitted.chart], [null, null, null]);
  assert.ok(pilot.hull().fittings.includes('mod_bank_shot'));
  assert.equal(state.player.credits, 5000 - SHELF_PRICE, 'fitting and undocking charge nothing more');
});

test('a short purse gets the counter’s words; a dearer counter still points at the Helios shelf', t => {
  const game = bouncePit(t);
  game.die();
  game.mount();
  const pilot = adventure(game, { credits: 500 });
  settleFirstTicket(game.state);
  const short = pilot.lead().rows[0];
  assert.equal(short.buy, null);
  assert.match(short.note, /^need 1,?000 cr$/);
  pilot.dock('station_forge');
  game.state.player.credits = 20000;
  game.state.player.researchedNodes.push('tech_ricochet_ballistics');
  const dear = pilot.lead();
  assert.equal(dear.rows[0].price, MODULES.find(def => def.id === 'mod_bank_shot').price);
  assert.match(dear.rows[0].route, /^Helios Shipworks · 1,500 cr · on the shelf now/);
  assert.equal(dear.chart.stationId, HELIOS);
});

test('a pilot who never flew Swarm gets no lead and buys Bank Shot the ordinary way', t => {
  resetCrucibleMetaForTests();
  t.after(resetCrucibleMetaForTests);
  const state = createGameState(7);
  const bus = createBus();
  t.after(() => bus.clear());
  const pilot = adventure({ state, bus, ctx: { state, bus, helpers: {}, registry: { get: () => null } } });
  assert.ok(!pilot.lead());
  bus.emit('ui:buyModule', { defId: 'mod_bank_shot' });
  assert.equal(state.player.credits, 5000, 'locked before the first ticket');
  settleFirstTicket(state);
  bus.emit('ui:buyModule', { defId: 'mod_bank_shot' });
  assert.equal(state.player.credits, 5000 - SHELF_PRICE);
  assert.ok(state.player.moduleInventory.some(item => item.defId === 'mod_bank_shot'));
});

test('the pin survives a profile reload and unknown ranks drop', t => {
  const game = bouncePit(t);
  game.die();
  game.mount().querySelector('.sf-runover__bridge').click();
  const saved = JSON.parse(JSON.stringify(loadCrucibleMeta().crossover));
  const back = migrateCrossover({ ...saved, seenRanks: [...saved.seenRanks, 'junk'] });
  assert.deepEqual([back.seenRanks, back.wantedRank], [[BOUNCE], BOUNCE]);
  assert.equal(migrateCrossover({ ...saved, wantedRank: 'junk' }).wantedRank, null);
});

// CONTENT-DEATH-ADVICE-ROPE: every death answer is usable advice and names no power or key.
test('every affix and job death answer is usable advice with no power or key names', t => {
  const banned = /\b(Pin|Shove|Bomb)\b|\b(LB|RB|LT|RT|RMB|LMB|Shift|Tab)\b|Key[A-Z]/;
  const expectedAffix = {
    shielded: 'Shielded: frost answers it. Pop it, or leave it and shoot what is behind it.',
    volatile: 'Volatile: it is a bomb that flies. Keep distance, or pop it from far off.',
  };
  for (const affix of SWARM_AFFIXES) {
    const game = pit(t);
    game.state.entities.get(4).data.swarmAffix = affix.id;
    const answer = game.die().teach.killerAnswer;
    assert.equal(answer, expectedAffix[affix.id] || `${affix.name} · ${affix.blurb}`, affix.id);
    assert.ok(!banned.test(answer), answer);
  }
  for (const job of Object.keys(ENEMY_JOB_WORDS)) {
    const game = pit(t);
    game.state.entities.get(4).data.combatJob = job;
    const answer = game.die().teach.killerAnswer;
    assert.equal(answer, ENEMY_JOB_WORDS[job].answer, job);
    assert.ok(!banned.test(answer), answer);
  }
});

test('runOverIsNewPilot holds through three finished runs and lifts at four', () => {
  const profile = (runs) => ({ records: { lifetime: { runs } } });
  assert.equal(runOverIsNewPilot(profile(0)), true);
  assert.equal(runOverIsNewPilot(profile(1)), true);
  assert.equal(runOverIsNewPilot(profile(3)), true);
  assert.equal(runOverIsNewPilot(profile(4)), false);
  assert.equal(runOverIsNewPilot(null), false);
  assert.equal(runOverIsNewPilot({}), false);
});

test('a new pilot plate keeps killer and advice, hides build bookkeeping; at four runs all rows return', t => {
  const detailRows = (root) => [...root.querySelectorAll('.sf-runover__detail')]
    .filter((el) => !String(el.className).includes('sf-runover__answer'));
  for (const runs of [1, 3]) {
    const game = pit(t);
    game.bus.emit('swarm:chain', { best: 5, wave: 5 });
    const result = game.die();
    seedLifetimeRuns(runs);
    const root = game.mount();
    assert.match(root.textContent, /Killed by/);
    assert.equal(root.querySelector('.sf-runover__answer').textContent, result.teach.killerAnswer,
      'the advice stays for a new pilot');
    assert.equal(root.querySelector('.sf-runover__next'), null, `runs=${runs}: no next-round row`);
    assert.equal(root.querySelector('.sf-runover__chain'), null, `runs=${runs}: no best-chain span`);
    assert.equal(root.querySelector('.sf-runover__row--build'), null, `runs=${runs}: no build row`);
    assert.equal(detailRows(root).length, 0, `runs=${runs}: no weapon detail under Killed by`);
    const again = root.querySelector('.sf-runover__again');
    assert.ok(again && !again.hidden, `runs=${runs}: the primary focus stop is a visible button`);
    assert.equal(root.querySelector('.sf-runover__bridge'), null,
      `runs=${runs}: no focus stop hides inside the omitted build row`);
  }
  const veteran = pit(t);
  veteran.bus.emit('swarm:chain', { best: 5, wave: 5 });
  veteran.die();
  seedLifetimeRuns(4);
  const root = veteran.mount();
  assert.ok(root.querySelector('.sf-runover__next'), 'at four runs the next-round row is back');
  assert.ok(root.querySelector('.sf-runover__chain'), 'at four runs the chain span is back');
  assert.ok(root.querySelector('.sf-runover__row--build'), 'at four runs the build row is back');
  assert.ok(detailRows(root).length >= 1, 'at four runs the weapon detail is back');
});

test('a haul of three or more answers the best moment unless a relay beat it', t => {
  const game = pit(t, 2);
  game.bus.emit('haul:grew', { count: 2 });
  game.bus.emit('haul:grew', { count: 4 });
  const result = game.die();
  assert.deepEqual(result.bestMoment, { kind: 'haul', count: 4, word: 'LITTERING', wave: 2 });
  assert.equal(runOverBestMomentLine(result), 'Littering, round 2.');

  const small = pit(t, 2);
  small.bus.emit('haul:grew', { count: 2 });
  assert.notEqual(small.die().bestMoment?.kind, 'haul', 'two aboard leaves the usual line');

  const relay = pit(t, 2);
  throwShip(relay);
  relay.bus.emit('haul:grew', { count: 8 });
  assert.equal(relay.die().bestMoment.kind, 'relay', 'a relay still wins over a haul');

  assert.equal(bestMomentFor({
    bestHaul: { count: 4, wave: 2 },
    stuntKills: [{ name: 'Room Kill', victim: 'a Wasp', wave: 2 }],
    bestChain: 9, chainWave: 2, waveStats: [{ wave: 1, kills: 9 }],
  }).kind, 'haul', 'the haul answers ahead of a room kill, a chain and a busy round');
});
