import assert from 'node:assert/strict';
import { createBus } from '../../src/core/eventBus.js';
import { createGameState } from '../../src/core/gameState.js';
import { hash32, mulberry32 } from '../../src/core/rng.js';
import { missions as missionsProto } from '../../src/systems/missions.js';
import { aftermathWrecks as aftermathProto } from '../../src/systems/aftermathWrecks.js';
import { scanner as scannerProto } from '../../src/systems/scanner.js';

const EXPECTED = Object.freeze({
  custody: Object.freeze({ branch: 'patrol', stationId: 'station_coalition', variant: 'custody_patrol' }),
  force: Object.freeze({ branch: 'traders', stationId: 'station_tethys', variant: 'force_manifest' }),
});

function harness(outcome) {
  const expected = EXPECTED[outcome];
  const state = createGameState(outcome === 'custody' ? 477 : 478);
  state.mode = 'flight';
  state.simTime = 60;
  state.playerId = 1;
  state.player.credits = 100_000;
  state.settings.gameplay.tutorialHints = false;
  state.onboarding = { active: false, finished: true };
  state.world.currentSectorId = 'sector_helios_prime';
  state.factions.faction_scn = { ...(state.factions.faction_scn || {}), rep: 100 };
  state.factions.faction_mts = { ...(state.factions.faction_mts || {}), rep: 100 };

  let nextId = 30;
  const player = { id: 1, type: 'ship', alive: true, team: 0, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 } };
  state.entities.set(player.id, player);
  const bus = createBus();
  const credits = [];
  bus.on('economy:grantCredits', (payload) => credits.push(payload));
  const helpers = {
    hash32,
    mulberry32,
    player: () => player,
    voice: { say: () => true },
    spawnEntity: (spec) => {
      const entity = { ...spec, id: nextId++, alive: true, pos: { ...spec.pos }, vel: spec.vel || { x: 0, z: 0 } };
      state.entities.set(entity.id, entity);
      state.entityList.push(entity);
      return entity;
    },
  };
  const aftermath = Object.assign({}, aftermathProto);
  aftermath.init({ state, bus, helpers, registry: { get: () => null } });
  const scanner = Object.assign({}, scannerProto);
  scanner.init({ state, bus, helpers, registry: { get: () => null } });
  const missions = Object.assign({}, missionsProto);
  missions.init({ state, bus, helpers, registry: { get: () => null } });
  missions.newGame();
  state.missions.active = [];
  state.ui.trackedMissionId = null;
  state.nav.waypoint = null;
  state.story.beatIndex = 5;
  state.story.branch = expected.branch;
  state.story.chainProgress = 0;
  state.story.flags.elroy_outcome = outcome;
  state.story.flags.pick_a_side_stake = outcome === 'custody' ? 'evidence_patrol' : 'manifest_charter';
  missions._syncCampaignSidecarAfterAdvance();
  missions._refreshNavigation({ forceStory: true, silent: true });
  return { state, bus, missions, credits, expected, aftermath, scanner, helpers, player };
}

function chainOffer(h) {
  const board = h.missions.ensureBoard(h.expected.stationId);
  const step = h.state.story.chainProgress + 1;
  const tag = `campaign47a:b5:${h.expected.branch}:${step}`;
  const offer = board.slots.find((row) => row.storyTag === tag);
  assert.ok(offer, `physical chain leg ${step} is posted`);
  return offer;
}

export function acceptChainLeg(h) {
  const offer = chainOffer(h);
  assert.equal(h.missions.acceptMission(offer.id), true);
  const mission = h.state.missions.active.find((row) => row.storyTag === offer.storyTag);
  assert.ok(mission);
  return mission;
}

function completePhysicalLeg(h, mission) {
  if (mission.type === 'bulk_trade') {
    h.bus.emit('economy:tradeCompleted', {
      side: 'sell', stationId: mission.destStationId,
      commodityId: mission.params.cmdtyId, qty: mission.objectiveTarget,
    });
    return;
  }
  h.state.world.currentSectorId = mission.destSectorId;
  h.bus.emit('sector:enter', { sectorId: mission.destSectorId });
  for (const targetId of [...mission.targetEntityIds]) {
    h.bus.emit('entity:killed', { id: targetId, killerId: h.state.playerId });
  }
}

export function fight() {
  const h = harness('custody');
  h.state.story.flags.weighing_receipt = { outcome: 'cleared_unverified' };
  const m = acceptChainLeg(h);
  h.state.world.currentSectorId = m.destSectorId;
  h.bus.emit('sector:enter', { sectorId: m.destSectorId });
  const target = h.state.entities.get(m.targetEntityIds[0]);
  assert.ok(target);
  h.player.pos = { ...target.pos };
  return { ...h, m, target };
}

export function kill(h) {
  h.target.alive = false;
  h.bus.emit('entity:killed', { id: h.target.id, killerId: h.player.id, type: 'ship', pos: { ...h.target.pos } });
  const marker = h.state.aftermathWrecks.bySector[h.m.destSectorId]?.find(row => row.victimId === h.target.id);
  assert.ok(marker);
  const wreck = h.aftermath._resolveBoundWreck(marker.markerId);
  assert.ok(wreck);
  return { marker, wreck };
}

export function scan(h) {
  h.state.input.actions ||= {}; h.state.input.actions.scanPulse = true;
  h.scanner.update(1 / 60, h.state);
}
export const paperRows = h => h.state.aftermathWrecks.patrolObservations;

export function pulse(h, seq = 1) {
  h.bus.emit('scan:pulse', { source: 'player-scanner', scannerId: h.player.id,
    scannerGeneration: h.player.occupantGeneration, seq, simTime: h.state.simTime,
    pos: { ...h.player.pos }, radius: 600 });
}

export function resolved(h, marker, wreck, override = {}) {
  h.bus.emit('scan:wreckResolved', { wreckId: wreck.id, markerId: marker.markerId,
    sectorId: marker.sectorId, pos: { ...wreck.pos }, ...override });
}
