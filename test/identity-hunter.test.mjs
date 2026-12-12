// The career posts the mark, the crew yields, and a real player-owned attachment
// crosses the lawful ring. No mission completion or recovery receipt is manufactured.
import assert from 'node:assert/strict';
import test from 'node:test';

import { createSimulation } from '../src/core/sim.js';
import { ensureCombatState } from '../src/combat/runtime.js';
import {
  CAREER_ORIGINS_EVENTS,
  createCareerOriginsSystem,
} from '../src/careers/origins/careerOrigins.js';
import { missions } from '../src/systems/missions.js';
import { pirateDisengage } from '../src/systems/pirateDisengage.js';
import { surrenderRecovery, SURRENDER_SECURE_REEL_WU } from '../src/systems/surrenderRecovery.js';
import { objectiveText } from '../src/ui/sim/missionRecap.js';

function route(h) {
  return h.state.careers.origins.__meta.routes.hunter;
}

function boot(t) {
  const sim = createSimulation({ seed: 12013, systems: [
    missions, createCareerOriginsSystem(), pirateDisengage, surrenderRecovery,
  ] });
  t.after(() => sim.dispose());
  const { state, bus } = sim;
  state.mode = 'flight';
  state.world.currentSectorId = 'sector_helios_prime';
  state.player.credits = 5000;
  sim.spawn({
    type: 'station', team: 2, factionId: 'faction_scn', pos: { x: 0, z: 0 }, radius: 90,
    data: { stationId: 'station_helios', factionId: 'faction_scn', sectorId: 'sector_helios_prime', size: 'M' },
  });
  const player = sim.spawn({ type: 'ship', team: 0, pos: { x: 1200, z: 0 }, hull: 200, hullMax: 200 });
  state.playerId = player.id;
  const credits = [], custody = [], options = [];
  bus.on('economy:grantCredits', p => credits.push(p.amount));
  bus.on('law:custodyTransfer', p => custody.push(p));
  bus.on('surrender:option', p => options.push(p));
  bus.emit('game:started', {});
  return { sim, state, bus, player, credits, custody, options,
    jobs: sim.registry.get('missions'), careers: sim.registry.get('careerOrigins') };
}

function target(h) {
  const mission = h.state.missions.active.find(m => m.id === route(h).activeMissionId);
  const mark = h.state.entities.get(mission.targetEntityIds[0]);
  assert.equal(mark.data.name, 'Rook Nine');
  return { mission, mark };
}

function accept(h) {
  h.bus.emit(CAREER_ORIGINS_EVENTS.ACCEPT, { careerId: 'hunter' });
  return target(h);
}

function wound(h, mark) {
  mark.hull = mark.hullMax * 0.25;
  h.bus.emit('combat:damage', { targetId: mark.id, attackerId: h.player.id, applied: 10 });
  h.sim.runTicks(65);
}

function kill(h, mark) {
  h.bus.emit('entity:killed', { id: mark.id, killerId: h.player.id, type: 'ship' });
}

function attachAndReel(h, mark) {
  const attachmentId = 'att_identity_hunter';
  const after = SURRENDER_SECURE_REEL_WU;
  ensureCombatState(h.state).attachments.byId[attachmentId] = {
    id: attachmentId, defId: 'tether_standard', ownerId: h.player.id, targetId: mark.id,
    state: 'active', restLength: after, lastTension: 0, lastImpulse: 0, physicsHandle: null,
  };
  h.state.player.tether = { active: true, targetId: mark.id, attachmentId, restLength: after, strain: 0.1, phase: 'loaded' };
  const line = { actorId: h.player.id, targetId: mark.id, attachmentId };
  h.bus.emit('tether:latched', line);
  h.bus.emit('tether:reel', { ...line, before: after + 10, after });
  assert.equal(mark.data.surrenderRecovery.phase, 'secured');
}

function enterHelios(h, mark) {
  Object.assign(h.player.pos, { x: 100, z: 0 });
  Object.assign(mark.pos, { x: 140, z: 0 });
  h.sim.step();
}

test('a kill before surrender pays 320 once and advances to the next writ', t => {
  const h = boot(t);
  const { mark } = accept(h);
  h.state.input.fire = true;
  wound(h, mark);
  assert.equal(mark.data.surrenderRecovery, undefined, 'holding the trigger keeps the kill route');
  kill(h, mark);
  kill(h, mark);
  assert.deepEqual(h.credits, [320]);
  assert.equal(route(h).contractIndex, 1);
});

test('holding fire opens a tow, releasing the Line loses the lock, Helios custody pays once', t => {
  const h = boot(t);
  const { mission, mark } = accept(h);
  assert.match(mission.brief, /320 cr dead, 480 cr alive/);
  assert.match(mission.brief, /40% hull/);
  wound(h, mark);
  assert.equal(mark.data.ai.fsm, 'surrender');
  assert.equal(mark.data.ai.passive, true);
  assert.match(objectiveText(mission), /reel.*Helios/i);
  assert.equal(h.options[0].destinationStationId, 'station_helios');
  assert.equal(h.options[0].rewardCr, 480);
  assert.equal(mission.reward_cr, 480);
  attachAndReel(h, mark);
  const waypoint = h.jobs._missionWaypoint(mission);
  assert.equal(waypoint.stationId, 'station_helios');
  assert.equal(waypoint.targetEntityId, undefined);
  assert.match(waypoint.reason, /Helios.*480/);
  h.state.player.tether.active = false;
  delete ensureCombatState(h.state).attachments.byId.att_identity_hunter;
  h.bus.emit('tether:released', { targetId: mark.id });
  assert.equal(h.jobs._missionWaypoint(mission).targetEntityId, mark.id);
  attachAndReel(h, mark);
  assert.deepEqual(h.credits, []);
  enterHelios(h, mark);
  assert.equal(h.custody.length, 1);
  assert.equal(h.custody[0].stationId, 'station_helios');
  kill(h, mark);
  kill(h, mark);
  assert.deepEqual(h.credits, [480]);
  assert.equal(route(h).contractIndex, 1);
});

test('executing the prisoner voids the writ and a dock reissue quotes and pays the lower fee', t => {
  const h = boot(t);
  const { mission, mark } = accept(h);
  wound(h, mark);
  kill(h, mark);
  assert.equal(route(h).status, 'recovering');
  assert.deepEqual(h.credits, []);
  h.bus.emit('dock:docked', { stationId: 'station_helios' });
  const retry = target(h);
  assert.notEqual(retry.mission.id, mission.id);
  assert.match(retry.mission.brief, /272 cr dead, 408 cr alive/);
  wound(h, retry.mark);
  attachAndReel(h, retry.mark);
  enterHelios(h, retry.mark);
  assert.deepEqual(h.credits, [408]);
  assert.equal(route(h).contractIndex, 1);
});

test('abandoning the career retires the tow and a fresh writ remains payable', t => {
  const h = boot(t);
  const { mission, mark } = accept(h);
  wound(h, mark);
  attachAndReel(h, mark);
  h.bus.emit(CAREER_ORIGINS_EVENTS.ABANDON, { careerId: 'hunter' });
  enterHelios(h, mark);
  assert.equal(route(h).status, 'abandoned');
  assert.deepEqual(h.credits, []);
  assert.equal(h.custody.length, 0);
  h.bus.emit(CAREER_ORIGINS_EVENTS.REOFFER, { careerId: 'hunter' });
  const fresh = accept(h);
  assert.notEqual(fresh.mission.id, mission.id);
  kill(h, fresh.mark);
  assert.deepEqual(h.credits, [320]);
});

test('Continue preserves a yielded warrant without inventing a player tether or a payment', t => {
  const old = boot(t);
  const original = accept(old);
  wound(old, original.mark);
  attachAndReel(old, original.mark);
  const saved = structuredClone({ missions: old.jobs.serialize(), careers: old.careers.serialize() });
  const h = boot(t);
  h.jobs.deserialize(saved.missions);
  h.careers.deserialize(saved.careers);
  h.bus.emit('save:loaded', {});
  h.sim.runTicks(16);
  const { mission, mark } = target(h);
  assert.equal(mark.data.surrenderRecovery.phase, 'awaiting_tether');
  assert.equal(mission.reward_cr, 480);
  assert.deepEqual(h.credits, []);
  attachAndReel(h, mark);
  enterHelios(h, mark);
  assert.deepEqual(h.credits, [480]);
});
