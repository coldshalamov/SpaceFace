// Script the opening lessons and contracts, then check the recovery berth.
import test from 'node:test';
import assert from 'node:assert/strict';

import { createSimulation } from '../src/core/sim.js';
import { createDockIntent } from '../src/core/dockIntent.js';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { installPlayerProfile } from '../src/save/store/playerProfile.js';
import { economy } from '../src/systems/economy.js';
import { missions } from '../src/systems/missions.js';
import { onboarding, BEATS } from '../src/systems/onboarding.js';
import { fragileCargo } from '../src/systems/fragileCargo.js';
import { runSession } from '../src/systems/runSession.js';
import { updateAdventureArenaSites } from '../src/systems/adventureArenaSites.js';
import { makeBudgetApi } from '../src/systems/spawnBudget.js';
import { fittingsFromDefaultModules, stationShopOffer } from '../src/systems/ships.js';
import { ADVENTURE_EPISODES } from '../src/data/adventureEpisodes.js';
import { ADVENTURE_ARENA_WORLD_SITES } from '../src/data/adventureArenaSites.js';
import { MODULES } from '../src/data/modules.js';
import { NEW_GAME, NEW_GAME_STARTERS } from '../src/data/newGameDefaults.js';
import { SECTOR_BY_ID } from '../src/data/sectors.js';
import { HITCH_CLAIM_STAGE } from '../src/data/claimableBodies.js';
import { sectorLocalToGlobalForSector } from '../src/data/sectorCoordinates.js';
import { FIRST_HOUR_FACTION_IDS } from '../src/data/factionPresence.js';
import {
  firstBoardActive, starterEpisodeOfferIdsReady,
} from '../src/data/starterJobs.js';
import { CONTRACT_47A_B0_TAG } from '../src/systems/missionShared.js';
import { adventureFittedRank, createAdventurePilot, resolveAdventureRankRoute } from '../src/data/pilotAdventure.js';
import { episodeRingMarkers } from '../src/ui/chart/chartObjective.js';
import { episodeObjectiveSource, objectiveMarkerLine, objectiveTravelReadout } from '../src/ui/hud.js';
import { stationBerthStage } from '../src/presentation/stationBerthStage.js';
import { stationScreen } from '../src/ui/station/stationScreen.js';
import { buildRecoveryPlan } from '../src/combat/playerDefeat.js';

const HELIOS = 'station_helios';
const HOME = 'sector_helios_prime';

function harness(t) {
  const sim = createSimulation({ seed: 4242, systems: [economy, missions, onboarding, fragileCargo, runSession], updateOrder: [] });
  t.after(() => sim.dispose());
  const { state, bus } = sim;
  const sys = sim.registry.get('onboarding');
  const board = sim.registry.get('missions');
  const starter = NEW_GAME_STARTERS.find((r) => r.id === 'starter_hitch');
  state.mode = 'flight';
  state.world.currentSectorId = HOME;
  state.simTime = 100;
  state.player.credits = NEW_GAME.credits;
  const player = sim.spawn({ type: 'ship', team: 0, hull: 200, hullMax: 200, radius: 8 });
  state.playerId = player.id;
  state.player.activeShipIndex = 0;
  state.player.ownedShips = [{ defId: starter.shipId, fittings: fittingsFromDefaultModules(starter.shipId, starter.fittedModules) }];
  for (const s of SECTOR_BY_ID.get(HOME).stations) sim.spawn({ type: 'station', pos: s.pos, data: { stationId: s.id, name: s.name } });
  const seen = [];
  const see = () => { const k = BEATS[state.onboarding.currentBeat]?.key; if (k && seen.at(-1) !== k) seen.push(k); };
  let nextId = 10000, nextGen = 5000;
  const helpers = {
    spawnBudget: makeBudgetApi(state),
    spawnEntity(spec) {
      const e = { ...spec, id: nextId++, alive: true, occupantGeneration: nextGen++ };
      e.pos = { ...spec.pos }; e.data = spec.data || {};
      state.entities.set(e.id, e); if (Array.isArray(state.entityList)) state.entityList.push(e);
      return e;
    },
    removeEntity(id) { state.entities.delete(id); return true; },
  };
  return {
    sim, state, bus, sys, board, player, helpers, seen, see,
    beat: () => BEATS[state.onboarding.currentBeat]?.key,
    tick(s = 5) { state.simTime += s; sys.update(0.25, state); see(); },
    start() { bus.emit('game:started', {}); this.tick(); },
    dock(id = HELIOS) { bus.emit('dock:docked', createDockIntent(state, { stationId: id })); state.ui.docked = true; state.ui.dockedStationId = id; see(); },
    undock() { const id = state.ui.dockedStationId; state.ui.docked = false; state.ui.dockedStationId = null; bus.emit('dock:undocked', { committed: true, intent: 'explicit', stationId: id }); },
    slots() { return board.ensureBoard(HELIOS).slots; },
    latch(target) { bus.emit('tether:latched', { sourceId: player.id, targetId: target.id, type: 'tether_standard' }); },
    cast(id) { return [...state.entities.values()].filter((e) => e.data?.episodeId === id); },
    // Cross a ring the way a pilot does, kill the cast through the runner, return the pay.
    clearEpisode(row) {
      const site = ADVENTURE_ARENA_WORLD_SITES.find((s) => s.siteId === row.siteId);
      const p = state.entities.get(state.playerId);
      state.world.currentSectorId = row.sectorId;
      p.pos = { x: site.center.x + row.ring.radiusWu + 1100, z: site.center.z };
      updateAdventureArenaSites(state, bus, 1 / 60, helpers);
      assert.equal(this.cast(row.id).length, 0, `${row.id}: nothing spawns outside the ring`);
      p.pos = { x: site.center.x + 700, z: site.center.z };
      updateAdventureArenaSites(state, bus, 1 / 60, helpers);
      assert.equal(this.cast(row.id).length, 6, `${row.id}: entering the ring fields the cast once`);
      const before = state.player.credits;
      for (const e of this.cast(row.id)) e.alive = false;
      state.simTime += 10;
      updateAdventureArenaSites(state, bus, 1 / 60, helpers);
      assert.deepEqual(state.missions.episodes[row.id].clearedAt, state.simTime, `${row.id}: clear is filed`);
      return state.player.credits - before;
    },
  };
}

test('adventure first hour in order: rope, raider, Helios ticket, yard raid, sluice, recovery', (t) => {
  const h = harness(t);
  const { state, bus } = h;
  const yard = ADVENTURE_EPISODES.find((r) => r.id === 'episode_yard_raid');
  const sluice = ADVENTURE_EPISODES.find((r) => r.id === 'episode_sluice_run');
  const spawned = [], cleared = [];
  bus.on('episode:spawned', (p) => spawned.push(p.id));
  bus.on('episode:cleared', (p) => cleared.push(p));

  // New save: rope the loose rock, face (latch) the raider, dock only counts at Helios.
  h.start();
  assert.equal(h.beat(), 'rope');
  const rock = state.entities.get(state.onboarding.openingCast.rock);
  assert.ok(rock?.alive, 'the loose rock is staged');
  h.latch(rock);
  bus.emit('massline:throw', { payloadId: rock.id, payloadGeneration: rock.occupantGeneration });
  h.tick();
  assert.equal(h.beat(), 'raider');
  h.latch(state.entities.get(state.onboarding.raid.ids.raider));
  h.tick();
  assert.equal(h.beat(), 'dock');
  h.dock('station_coalition'); h.undock();
  assert.equal(h.beat(), 'dock', 'only Helios completes the dock beat');
  h.dock(HELIOS);
  assert.equal(h.beat(), 'ticket');
  const sampleLeg = state.missions.active.find((m) => m.storyTag === CONTRACT_47A_B0_TAG);
  assert.ok(sampleLeg && sampleLeg.status === 'active', "Kessler's 47-A leg is live under the ticket beat");
  assert.deepEqual(stationBerthStage(state.ui.dockedStationId), { scene: 'berth' }, 'docked at Helios returns the berth stage');
  assert.deepEqual(stationScreen.stage({ state }), { scene: 'berth' });

  // Turning Kessler's job in at the berth ends the rail and opens the board behind it.
  bus.emit('mission:completed', { missionId: sampleLeg.id, source: 'storyInstalled' });
  h.see();
  assert.equal(h.beat(), 'free');
  assert.deepEqual(h.seen, ['rope', 'raider', 'dock', 'ticket', 'free'], 'beats arrive in order');
  state.story.beatIndex = 1;

  // Hull ticket on the table at first dock; first board = rope/run for a Hitch within the faction cap.
  const slots = h.slots();
  const ticket = slots.find((o) => o.source === 'starterJob');
  assert.ok(ticket, 'the hull ticket is posted at first dock');
  assert.equal(firstBoardActive(state), true);
  const firstBoard = slots.filter((o) => o.source === 'firstBoard');
  assert.deepEqual(firstBoard.map((o) => o.params.firstBoardVerb), ['rope', 'run']);
  assert.ok(new Set(firstBoard.map((o) => o.factionId)).size <= 4, 'at most four factions');
  for (const o of firstBoard) assert.ok(FIRST_HOUR_FACTION_IDS.includes(o.factionId), `${o.factionId} inside the cap`);
  assert.deepEqual(starterEpisodeOfferIdsReady(state), [], 'no episode before the first ticket settles');

  bus.emit('ui:acceptMission', { missionId: ticket.id });
  const job = state.missions.active.find((m) => m.sourceOfferId === ticket.id);
  assert.ok(job, 'the real accept path activated the ticket');

  // Settle the ticket the way the Rope does, boulder in the hopper; the yard raid posts behind it.
  const boulder = state.entities.get(job.targetEntityIds[0]);
  boulder.pos = sectorLocalToGlobalForSector(HITCH_CLAIM_STAGE.hopperLocal, HITCH_CLAIM_STAGE.sectorId);
  h.latch(boulder);
  assert.equal(state.missions.active.some((m) => m.id === job.id), false, 'ticket settled');
  assert.deepEqual(starterEpisodeOfferIdsReady(state), ['episode_yard_raid']);
  assert.ok(h.slots().some((o) => o.source === 'starterEpisode'), 'board posts the yard raid');

  // Beside the ticket: Coupler Head and rank 1 of +1 Shot both affordable at Helios.
  const couplerPrice = stationShopOffer(MODULES.find((m) => m.id === 'mod_line_head_coupler'), HELIOS).price;
  const shot = resolveAdventureRankRoute('gunner_plus_shot', {
    pilot: state.player.pilot || createAdventurePilot(), stationId: HELIOS, starterTicketDone: true,
  });
  assert.equal(shot.hourOne.open, true);
  assert.ok(state.player.credits >= couplerPrice + shot.hourOne.price,
    `credits ${state.player.credits} cover Coupler ${couplerPrice} beside rank-1 ${shot.hourOne.price}`);

  // Take the yard raid: GOAL names its ring in-sector, nothing spawns until crossed.
  bus.emit('ui:acceptMission', { missionId: yard.id });
  assert.ok(state.missions.active.some((m) => m.params?.episodeId === yard.id), 'live accept took the episode');
  h.undock();
  state.world.currentSectorId = yard.sectorId;
  const site = ADVENTURE_ARENA_WORLD_SITES.find((s) => s.siteId === yard.siteId);
  const source = episodeObjectiveSource(state, episodeRingMarkers({ state }));
  assert.equal(source.episodeId, yard.id);
  assert.deepEqual({ ...source.pos }, { ...site.center });
  assert.match(objectiveMarkerLine(state, source.label, objectiveTravelReadout(state, { pos: source.pos })), /^GOAL · THE FORGE YARD RAID/);
  const yardPay = h.clearEpisode(yard);
  assert.deepEqual(spawned, ['episode_yard_raid']);
  assert.equal(cleared.at(-1).rewardCr, yardPay, 'clearing pays the quoted purse');
  assert.ok(yardPay >= yard.rewardCr);
  assert.equal(adventureFittedRank(state.player.pilot, 'gunner_plus_shot'), 1, 'the item/rank lands once');

  // Sluice unlocks only now, with the same rules; its rank lands too.
  assert.deepEqual(starterEpisodeOfferIdsReady(state), ['episode_sluice_run']);
  state.world.currentSectorId = HOME; h.dock(HELIOS);
  bus.emit('ui:acceptMission', { missionId: sluice.id });
  assert.ok(state.missions.active.some((m) => m.params?.episodeId === sluice.id));
  h.undock();
  const sluicePay = h.clearEpisode(sluice);
  assert.equal(cleared.at(-1).id, sluice.id);
  assert.ok(sluicePay >= sluice.rewardCr);
  assert.equal(adventureFittedRank(state.player.pilot, 'gunner_bounce'), 1);
  assert.deepEqual(starterEpisodeOfferIdsReady(state), [], 'both episodes retire from the board');

  // Death wakes the pilot at a lawful berth through the real recovery planner.
  const plan = buildRecoveryPlan(state, state.entities.get(state.playerId));
  assert.ok(plan.stationId, 'recovery berth resolves');
  assert.equal(plan.sectorId, 'sector_ceres_belt');
  assert.equal(plan.stationName.length > 0, true, 'the wake berth is named');
});

test('a returning pilot (completed profile) skips the lessons', () => {
  // The profile now reaches the sim through the player port, not localStorage.
  const rows = { settings: null };
  const port = { postMessage() {}, addEventListener() {} };
  installPlayerProfile({ port, rows });
  const start = () => {
    const state = createGameState(4242);
    const bus = createBus();
    const sys = Object.create(onboarding);
    sys.init({ state, bus, helpers: { voice: { say: () => true } }, registry: null });
    bus.emit('game:started', {});
    return state;
  };
  try {
    assert.equal(start().onboarding.finished, false, 'fresh profile gets the lessons');
    rows.settings = JSON.stringify({ settings: { completedFirstHour: true } });
    const again = start();
    assert.equal(again.onboarding.finished, true, 'completed profile starts free');
    assert.equal(BEATS[again.onboarding.currentBeat].key, 'free');
    assert.equal(again.onboarding.raid, null);
    assert.ok(!again.onboarding.openingCast?.rock, 'no lesson cast is staged for a returning pilot');
  } finally {
    rows.settings = null;
    installPlayerProfile({ port, rows });
  }
});
