import assert from 'node:assert/strict';
import test from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { hash32, mulberry32 } from '../src/core/rng.js';
import { missions as missionsProto } from '../src/systems/missions.js';

const CONTRACT_47A_B2_TAG = 'campaign47a:b2:elroy';

function harness() {
  const state = createGameState(472);
  state.mode = 'flight';
  state.simTime = 30;
  state.playerId = 1;
  state.player.cargo = { items: {}, usedVolume: 0, usedMass: 0, capVolume: 40, capMass: 200 };
  state.player.targetId = null;
  state.settings.gameplay.tutorialHints = false;
  state.onboarding = { active: false, finished: true };
  state.world.currentSectorId = 'sector_tethys_junction';
  state.factions.faction_scn = { ...(state.factions.faction_scn || {}), rep: 100 };

  let nextId = 10;
  const player = { id: 1, type: 'ship', alive: true, team: 0, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 } };
  state.entities.set(player.id, player);
  const bus = createBus();
  const credits = [];
  const resolved = [];
  bus.on('economy:grantCredits', (payload) => credits.push(payload));
  bus.on('story:elroyResolved', (payload) => resolved.push(payload));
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
  const missions = Object.assign({}, missionsProto);
  missions.init({ state, bus, helpers, registry: { get: () => null } });
  missions.newGame();
  state.missions.active = [];
  state.ui.trackedMissionId = null;
  state.story.beatIndex = 2;
  missions._syncCampaignSidecarAfterAdvance();
  // W-BOOKS-0-2 (§34.7): the register contract posts only after the cinder board, the
  // Compost Run, and the Nest are done — stamp those steps so the departure dispatches
  // the named writ, exactly as a save resuming late in Book 2 would.
  state.story.campaign47a.stepProgress = state.story.campaign47a.stepProgress || {};
  state.story.campaign47a.stepProgress['2'] = {
    completed: ['cinder_board', 'compost', 'nest'], updatedAtS: 30,
  };

  return { state, bus, missions, player, credits, resolved };
}

function departForElroy(h) {
  // The authored writ only dispatches when the pilot actually leaves the station that owns the
  // offer, so name it: missions._activateBookContractOnDeparture refuses a dock:undocked with no
  // station (and no remembered dock) rather than posting the writ from anywhere.
  h.bus.emit('dock:undocked', { stationId: 'station_tethys' });
  const mission = h.state.missions.active.find((row) => row.storyTag === CONTRACT_47A_B2_TAG);
  assert.ok(mission, 'departing Tethys dispatches the register writ');
  assert.equal(mission.type, 'bounty_hunt');
  assert.equal(h.state.ui.trackedMissionId, mission.id);
  h.state.world.currentSectorId = mission.destSectorId;
  h.bus.emit('sector:enter', { sectorId: mission.destSectorId });
  const elroy = mission.targetEntityIds
    .map((id) => h.state.entities.get(id))
    .find((entity) => entity && entity.data && entity.data.storyTargetId === 'npc_elroy');
  assert.ok(elroy && elroy.alive, 'the named vessel is a physical mission target');
  return { mission, elroy };
}

test('47-A B2 posts the register writ — scan identifies Elroy, fire resolves force', () => {
  const h = harness();
  const { mission, elroy } = departForElroy(h);
  elroy.pos = { x: 5, z: 0 };

  // Scan first — the UNKNOWN resolves to the filed civilian hull before the tag closes.
  h.bus.emit('scan:completed', { targetId: elroy.id });
  assert.equal(mission.params.investigationStage, 'identified');
  assert.equal(mission.params.identifiedBy, 'scanner');

  // Registry force requires an actual dead victim killed by the player (registryWritForce checks
  // `target.alive === false`), which is the order combat itself uses: the victim is marked dead,
  // then the synchronous entity:killed event is emitted.
  elroy.alive = false;
  h.bus.emit('entity:killed', { id: elroy.id, killerId: h.state.playerId });
  assert.equal(h.resolved.length, 1);
  assert.equal(h.resolved[0].outcome, 'force');
  assert.equal(h.state.story.flags.elroy_outcome, 'force');
  assert.equal(h.state.story.beatIndex, 3, 'the writ closes First Blood when the list is done');
  assert.equal(h.credits.filter((row) => row.amount === 800).length, 1);
  const receipt = h.state.missions.receipts.find((row) => row.missionId === mission.id);
  assert.equal(receipt.outcome, 'completed');
});

test('47-A B2 register writ — reel, follow the live berth waypoint and transfer without a kill', () => {
  const h = harness();
  const { mission, elroy } = departForElroy(h);
  elroy.pos = { x: 5, z: 0 };
  h.bus.emit('scan:completed', { targetId: elroy.id });
  // Custody is physical (PRI-10g R15, src/missions/registryWrit.js registryWritCustody): an
  // ID-only reel report no longer resolves the writ. The reel must come from the player's live
  // tether attachment on this living vessel, reeled this tick to the reported rest length.
  const player = h.state.entities.get(h.state.playerId);
  player.occupantGeneration = 11;
  elroy.occupantGeneration = 22;
  h.state.tick = 900;
  const attachment = {
    id: 'att_custody', state: 'active', defId: 'tether_standard',
    ownerId: h.state.playerId, targetId: elroy.id, physicsHandle: 7,
    ownerGeneration: 11, targetGeneration: 22,
    lastReelTick: 900, reelRevision: 1, restLength: 50,
  };
  h.state.combat = h.state.combat || {};
  h.state.combat.attachments = h.state.combat.attachments || {};
  h.state.combat.attachments.byId = { ...(h.state.combat.attachments.byId || {}), [attachment.id]: attachment };
  h.state.player.tether = { active: true, targetId: elroy.id, attachmentId: attachment.id };
  const station = h.missions.helpers.spawnEntity({ type: 'station', data: { stationId: 'station_expanse' }, pos: { x: 1800, z: 0 } });
  h.bus.emit('tether:reel', {
    actorId: h.state.playerId, targetId: elroy.id, attachmentId: attachment.id, before: 51, after: 50,
  });
  assert.equal(h.resolved.length, 0);
  const waypoint = h.missions._missionWaypoint(mission);
  assert.equal(waypoint.stationId, 'station_expanse');
  assert.deepEqual(waypoint.pos, station.pos);
  const saved = JSON.parse(JSON.stringify(h.missions.serialize()));
  assert.equal(saved.active.find(m => m.id === mission.id).params.investigationStage, 'towing');
  const resumed = harness();
  resumed.missions.deserialize(saved);
  resumed.state.world.currentSectorId = mission.destSectorId;
  resumed.bus.emit('sector:enter', { sectorId: mission.destSectorId });
  resumed.missions.update(1 / 60, resumed.state);
  const recovery = resumed.state.missions.active.find(m => m.id === mission.id);
  assert.equal(recovery.params.investigationStage, 'recover');
  assert.equal(recovery.params.identifiedBy, 'scanner');
  assert.equal(resumed.missions._missionWaypoint(recovery).targetEntityId, recovery.targetEntityIds[0]);
  assert.equal(resumed.credits.length, 0, 'Continue without a physical tow never pays');
  elroy.pos.x = waypoint.pos.x - 400;
  player.pos.x = elroy.pos.x + 5;
  h.missions.update(1 / 60, h.state);
  assert.equal(h.resolved.length, 1);
  assert.equal(h.resolved[0].outcome, 'custody');
  assert.equal(h.state.story.flags.elroy_outcome, 'custody');
  assert.equal(h.state.story.beatIndex, 3);
  assert.equal(h.credits.filter((row) => row.amount === 800).length, 1);
  const receipt = h.state.missions.receipts.find((row) => row.missionId === mission.id);
  assert.equal(receipt.outcome, 'completed');
});
