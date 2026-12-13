import { isSlateCore, slateCoreLayout } from '../../src/missions/slateCoreWorksite.js';
import { hasMawReceiving, mawReceivingLayout } from '../../src/missions/mawWorksite.js';
import { getCombatKernel } from '../../src/combat/kernel.js';
import { UNDERSTORY_RECEIVER } from '../../src/data/understoryReceiver.js';
import assert from 'node:assert/strict';

// Campaign fixtures omit input and the physics world. Let the mission
// place its own body, then deliver the Line's actual latch notification.
export function latchMarkedSample({ state, missions, helpers, bus }) {
  const mission = state.missions.active.find(row => row?.status === 'active'
    && row.storyTag === 'campaign47a:b0:recovery');
  assert.ok(mission, 'the accepted 47-A recovery mission must exist');
  state.world.currentSectorId = mission.destSectorId;
  // World generation normally contributes the marked rock. The towable
  // sample is a different body minted beside it by the mission.
  const source = mission.params?.sampleSource;
  helpers.spawnEntity({ type: 'asteroid', pos: mission.params?.samplePos || { x: 40, z: 0 },
    vel: { x: 0, z: 0 }, homeSectorId: mission.destSectorId,
    data: { homeSectorId: mission.destSectorId, fieldId: source?.fieldId || 'f_helios_starter',
      asteroidSlotId: source?.slotId || 'boulder:helios_boulder_rim', oreHP: 100 } });
  const body = missions._resolveContract47aSampleSource(mission);
  assert.ok(body?.data?.contract47aSample && body.data.missionTag === mission.id);
  assert.equal(state.entities.get(body.id), body);
  state.player.tether = { active: true, sourceId: state.playerId, targetId: body.id };
  bus.emit('tether:latched', state.player.tether);
  assert.equal(mission.params.sampleRecovered, true, 'the player latched the marked 47-A body');
}

export function feedReceivingGarden(h, m) {
  // The same authored receiver exists on the ordinary Charon route without an Understory kill.
  h.understory.update(1 / 60, h.state);
  const garden = h.state.entityList.find(e => e.alive !== false
    && e.data?.gardenId === UNDERSTORY_RECEIVER.gardenId);
  assert.ok(garden, 'the real authored receiving garden is present');
  const wreck = m.params.cinderMarkedWrecks.map(ref => h.aftermath._resolveBoundWreck(ref.markerId))
    .find(e => e && e.alive !== false);
  assert.ok(wreck, 'feed one surviving actual Cinder hull, not a synthetic garden event');
  const markerId = wreck.data.markerId;
  const credits = h.state.player.credits;
  wreck.pos = { ...garden.pos };
  wreck.vel = { x: 0, z: 0 };
  h.state.player.tether = { active: true, targetId: wreck.id };
  h.understory.update(1 / 60, h.state);
  h.state.player.tether = null;
  assert.equal(wreck.alive, false, 'the garden actually consumed the bound hull');
  assert.equal(h.aftermath._markerById(markerId), null, 'the eaten canonical mass cannot reappear or sell');
  assert.equal(garden.data.gardenStage, 2, 'one fractured Cinder hull can open the Nest');
  assert.equal(garden.data.gardenFirstPlayerGrowth.fedMass, wreck.mass);
  assert.equal(garden.data.compostFedMass, wreck.mass, 'no credit for the detached plates');
  assert.equal(h.state.player.credits, credits, 'first growth is not the separate 240t payout');
}

export function deliverAtReceiver(h, mission, target) {
  const slate = isSlateCore(mission);
  const layout = slate ? slateCoreLayout() : hasMawReceiving(mission) ? mawReceivingLayout() : null;
  if (!layout) return false;
  const { state, bus, missions } = h;
  if (slate) {
    assert.deepEqual(state.nav.waypoint.pos, { x: target.pos.x, z: target.pos.z });
    bus.emit('tether:latched', { sourceId: 999, targetId: target.id });
    assert.equal(mission.params.slateCore.handled, false, 'another pilot cannot claim delivery custody');
    assert.deepEqual(state.nav.waypoint.pos, { x: target.pos.x, z: target.pos.z });
  }
  const plotted = { kind: 'nav', label: 'Pilot’s chart course', pos: { x: -900, z: 1120 } };
  if (slate) state.nav.waypoint = plotted;
  bus.emit('tether:latched', { sourceId: state.playerId, targetId: target.id });
  state.player.tether = { active: true, targetId: target.id };
  if (slate) {
    missions._ensureMissionTargets(mission);
    assert.equal(state.nav.waypoint, plotted, 'the explicit course remains in control');
    assert.equal(missions.trackMission(mission.id), true);
    const turn = state.nav.waypoint.pos;
    assert.equal(turn.x, layout.gantry.x);
    assert.ok(Math.abs(turn.z - layout.gantry.z) > 48, 'the route clears the drum with a full core');
    target.pos = { ...turn };
    missions._ensureMissionTargets(mission);
    assert.deepEqual(state.nav.waypoint.pos, layout.receiver, 'the route advances to the real receiver after the turn');
    assert.equal(state.nav.waypoint.stationId, null, 'the refinery cannot override the receiving beacon position');
    state.player.tether = { active: false, targetId: null };
    bus.emit('tether:detached', { ownerId: state.playerId, targetId: target.id });
    missions._ensureMissionTargets(mission);
    assert.deepEqual(state.nav.waypoint.pos, { x: target.pos.x, z: target.pos.z }, 'the mission marks the released core');
  }
  target.pos = { ...layout.receiver };
  target.vel = { x: 0, z: 0 };
  missions._ensureMissionTargets(mission);
  state.player.tether = { active: false, targetId: null };
  if (!slate && mission.params.mawStuns < mission.params.mawStunsNeeded) return true;
  assert.equal(mission.status, 'completed', `${mission.storyTag} settles at its authored receiver`);
  const receipt = slate ? mission.params.slateReceipt : mission.params.mawReceipt;
  assert.equal(receipt?.missionId, mission.id);
  assert.deepEqual(receipt.receiver, layout.receiver);
  return true;
}

export function transferElroy({ state, bus, helpers, missions }, mission) {
  const player = state.entities.get(state.playerId);
  const target = state.entities.get(mission.targetEntityIds[0]);
  const berth = helpers.spawnEntity({ type: 'station', pos: { x: 1800, z: 0 }, data: { stationId: 'station_expanse' } });
  helpers.combatPhysics = { createAttachment: () => ({ id: 'constraint' }), cutAttachment: () => true,
    setAttachmentReel: ({ restLength }) => ({ restLength }) };
  const { attachments } = getCombatKernel({ state, bus, helpers });
  target.pos.x = player.pos.x + 50;
  const link = attachments.create({ defId: 'tether_standard', ownerId: player.id, targetId: target.id,
    sourceWorld: { ...player.pos, y: 0 }, targetWorld: { ...target.pos, y: 0 } });
  assert.ok(link.ok, link.reason);
  state.player.tether = { active: true, targetId: target.id, attachmentId: link.attachment.id };
  assert.ok(attachments.reel(link.attachment.id, -1).ok);
  assert.equal(mission.params.investigationStage, 'towing');
  player.pos.x = berth.pos.x - 350;
  target.pos.x = player.pos.x + 50;
  missions._tickRegistryTow(mission, state.missions.active.indexOf(mission));
}
