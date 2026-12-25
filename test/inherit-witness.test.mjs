import test from 'node:test';
import assert from 'node:assert/strict';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createCombatCatalog, ensureCombatState, ensureCombatant } from '../src/combat/runtime.js';
import { createStatusService } from '../src/combat/statuses.js';
import { runSession } from '../src/systems/runSession.js';
import { survivalResults } from '../src/systems/survivalResults.js';
import { ships } from '../src/systems/ships.js';
import { economy } from '../src/systems/economy.js';
import { emptyCrucibleProfile, loadCrucibleMeta, pinSwarmRank, resetCrucibleMetaForTests,
  saveCrucibleMeta, settleCrucibleRun, mergeCrucibleProfiles } from '../src/systems/survivalRecords.js';
import { SWARM_RANK_BOUNCE_ID as BOUNCE, SWARM_RANK_FLAME_ID as FLAME } from '../src/data/swarmRanks.js';
import { migrateCrossover } from '../src/data/swarmCrossover.js';
import { crucibleResultsScreen } from '../src/ui/screens/crucible.js';
import { fittedRanksModel, bestSwarmRunBlock } from '../src/ui/station/screens/shipworks.js';
import { openGalaxyMap, peekMapOpenIntent } from '../src/ui/mapAuthority.js';
import { installDom } from './helpers/mini-dom.mjs';

function pit(t, { practice = false } = {}) {
  resetCrucibleMetaForTests();
  const state = createGameState(4242);
  const bus = createBus();
  const owner = Object.create(runSession);
  const results = Object.create(survivalResults);
  const ctx = { state, bus, helpers: {}, registry: { get: k => ({ survivalResults: results, economy })[k] || null } };
  economy.init(ctx);
  ships.init(ctx);
  economy.newGame();
  ships.newGame();
  state.playerId = 1;
  const foe = { id: 2, alive: true, type: 'ship', team: 2, pos: { x: 30, z: 0 }, data: {}, hull: 500, hullMax: 500 };
  state.entities.set(2, foe);
  state.entityList.push(foe);
  owner.init(ctx);
  results.init(ctx);
  t.after(() => { results.destroy(); bus.clear(); resetCrucibleMetaForTests(); });
  bus.emit('run:beginRequested', { kind: 'survival', ruleset: 'swarm', seed: 4242, arenaId: 'helios_core', practice });
  for (const nextPhase of ['arena_intro', 'wave_intro', 'active']) {
    bus.emit('run:transitionRequested', { expectedPhase: state.run.phase, nextPhase, reason: 'test', tick: 0 });
  }
  // Start mid-fight with both temporary cards. Neither is a discovery until it works.
  state.run.pilot.nodes.push(BOUNCE, FLAME);
  const die = () => {
    bus.emit('run:endRequested', { outcome: 'defeat', reason: 'dead', tick: 34 });
    const result = results.lastResult();
    assert.equal(result.outcome, 'defeat');
    return result;
  };
  const berth = () => {
    bus.emit('run:transitionRequested', { expectedPhase: state.run.phase, nextPhase: 'inactive', reason: 'left', tick: 35 });
    ships.newGame();
    state.player.credits = 5000;
    state.ui.docked = true;
    state.ui.dockedStationId = 'station_helios';
  };
  const lead = () => fittedRanksModel(state, state.player.ownedShips[state.player.activeShipIndex]).lead;
  return { ctx, state, bus, die, berth, lead, foe };
}

test('a real burn before round ten names Flame but grants no stock, rank, hull or money', t => {
  const { state, bus, die, berth, lead, foe } = pit(t);
  const catalog = createCombatCatalog();
  ensureCombatState(state);
  ensureCombatant(state, foe, catalog);
  const service = createStatusService({ state, bus, catalog });
  const runtime = state.combat.entities[foe.id];
  service.schedule(foe, runtime, { id: 'status_burning', stacks: 1, durationTicks: 60, applyTick: 0 },
    { attackerId: state.playerId });
  service.advance(foe, runtime, () => ({ ok: true }));
  assert.equal(die().witnessedRank, FLAME);
  const ledger = loadCrucibleMeta().crossover;
  assert.deepEqual(ledger.seenRanks, [FLAME]);
  assert.deepEqual(ledger.earned, {});
  assert.equal(pinSwarmRank(BOUNCE), false);
  berth();
  const row = lead().rows[0];
  assert.equal(row.status, 'Seen');
  assert.match(row.name, /Flame.*Incendiary/);
  assert.match(row.route, /Research/);
  assert.equal(row.held, 0);
  assert.equal(row.buy, null);
  assert.equal(state.player.credits, 5000);
});

test('the real loss plate pins Bounce, the chart previews without tracking, and the counter sells it once', t => {
  const { ctx, state, bus, die, berth, lead } = pit(t);
  bus.emit('projectile:bounced', { ownerId: state.playerId, projectileId: 91, targetId: 4 });
  assert.equal(die().witnessedRank, BOUNCE);
  // 87768221ff: a pilot in their first three runs sees killer and advice only,
  // with the build rows (and the pin inside them) hidden. This plate check is
  // about a veteran pilot, so record the earlier runs before mounting.
  const veteran = loadCrucibleMeta();
  veteran.records.lifetime.runs = 10;
  saveCrucibleMeta(veteran);
  const { document, restore } = installDom();
  const screen = Object.create(crucibleResultsScreen);
  const root = document.body.appendChild(document.createElement('div'));
  state.ui.screenStack = ['crucibleResults'];
  ctx.screenManager = { syncVisibility() {}, pushScreen: () => true };
  screen.mount(root, ctx);
  t.after(() => { screen.dispose(); restore(); });
  const pin = root.querySelector('.sf-runover__bridge');
  assert.match(pin.textContent, /Pin Bounce/);
  pin.click();
  assert.equal(loadCrucibleMeta().crossover.wantedRank, BOUNCE);
  berth();
  // PLAY-LEAD migration (old rule: chart offered to a pinned pilot wherever
  // docked; new rule: chart is derived from the route seller and shown only
  // when docked away from that seller — a chart to the station you are
  // already at carries no information). Dock at Ceres for the preview click.
  state.ui.dockedStationId = 'station_ceres';
  state.missions.trackedId = 'starter_hitch';
  const fresh = lead();
  assert.equal(fresh.rows[0].status, 'Seen');
  assert.match(fresh.rows[0].route, /first ticket/);
  assert.equal(peekMapOpenIntent(state), null);
  const block = bestSwarmRunBlock(fresh, null, intent => openGalaxyMap(ctx, intent));
  block.querySelector('button').click();
  assert.equal(peekMapOpenIntent(state).stationId, 'station_helios');
  assert.equal(state.missions.trackedId, 'starter_hitch');
  assert.equal(state.player.credits, 5000);
  state.ui.dockedStationId = 'station_helios'; // stocked/buy read at the seller dock
  settleCrucibleRun({ result: { outcome: 'defeat', ruleset: 'swarm', wavesCleared: 10, deepestWave: 11 },
    run: { kind: 'survival', ruleset: 'swarm', wave: 11 } });
  const stocked = lead().rows[0];
  assert.equal(stocked.status, 'Stocked');
  assert.equal(stocked.price, 1500);
  bus.emit('ui:buyModule', { defId: stocked.buy.defId });
  assert.equal(state.player.credits, 3500);
  assert.equal(loadCrucibleMeta().crossover.wantedRank, null);
  const owned = lead().rows[0];
  assert.match(owned.status, /^Owned/);
  const item = state.player.moduleInventory.find(it => it.defId === stocked.buy.defId);
  bus.emit('ui:fitModule', { instanceId: item.instanceId, shipIndex: state.player.activeShipIndex,
    slotIndex: owned.buy.slotIndex });
  assert.match(lead().rows[0].status, /^Fitted.*rank 1/);
  assert.equal(state.player.credits, 3500);
});

test('practice, an unused card and a rival bounce never write a discovery', t => {
  for (const practice of [true, false]) {
    const { state, bus, die } = pit(t, { practice });
    bus.emit('projectile:bounced', { ownerId: practice ? state.playerId : 2, projectileId: 91 });
    assert.equal(die().witnessedRank, undefined);
    assert.equal(loadCrucibleMeta().crossover.seenRanks, undefined);
  }
});

test('legacy crossover migration and merged profiles retain only real stock leads', () => {
  const old = { earned: {}, seenHulls: {}, seenWeapons: {} };
  assert.deepEqual(migrateCrossover(old), old);
  const merged = mergeCrucibleProfiles({ ...emptyCrucibleProfile(), crossover: old }, {
    ...emptyCrucibleProfile(),
    crossover: { seenRanks: [BOUNCE, BOUNCE, 'junk'], wantedRank: BOUNCE },
  });
  assert.deepEqual(merged.crossover.seenRanks, [BOUNCE]);
  assert.equal(merged.crossover.wantedRank, BOUNCE);
  assert.deepEqual(merged.crossover.earned, {});
});
