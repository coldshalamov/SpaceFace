import assert from 'node:assert/strict';
import test from 'node:test';
import { checkpointFlight, takeCheckpointTow } from './helpers/checkpoint-flight.mjs';
import { createPracticeYard } from '../src/systems/practiceYard.js';
import { HELIOS_PRACTICE_YARD as YARD } from '../src/data/heliosPracticeYard.js';
import { getCombatKernel } from '../src/combat/kernel.js';
import { scalarHitToDamagePacket } from '../src/combat/damage.js';
import { runSession } from '../src/systems/runSession.js';
import { world } from '../src/systems/world.js';
import { installAdventureXp } from '../src/world/adventureXp.js';
import { departureRig, departureTrial } from '../src/ui/station/stationDepartureModel.js';

test('Heavy Slugs opens a free punt lane, then gives the same tracked tow back without a reward', t => {
  const h = checkpointFlight(t, [runSession, createPracticeYard()]);
  const { state, sim } = h;
  const yard = sim.registry.get('practiceYard');
  const player = state.entities.get(state.playerId);
  const job = takeCheckpointTow(h);
  const ctx = Object.assign(Object.create(world), { state, bus: sim.bus, helpers: sim.helpers });
  installAdventureXp(ctx);
  sim.bus.on('ui:setCourse', payload => ctx._onSetCourse(payload));
  state.ui.docked = true;
  state.ui.dockedStationId = 'station_helios';
  const rig = departureRig(state);
  assert.equal(departureTrial(state, rig), null);
  sim.bus.emit('pilot:xpEarned', { xp: 100, source: 'job' });
  sim.bus.emit('pilot:nodeRequested', { nodeId: 'bruiser_heavy_slugs' });
  assert.ok(state.player.pilot.nodes.includes('bruiser_heavy_slugs'));
  const practiceTrial = departureTrial(state, rig);
  assert.equal(practiceTrial, 'punt');
  const balance = state.player.credits;
  const xp = state.player.pilot.xp;
  const records = JSON.stringify(state.player.practiceYard);
  sim.bus.emit('dock:undocked', { committed: true, intent: 'explicit', practiceTrial });
  state.ui.docked = false;
  state.ui.dockedStationId = null;
  yard.update(1 / 60, state);
  assert.equal(state.nav.waypoint.label, YARD.name);
  assert.equal(state.ui.trackedMissionId, job.id);
  player.pos = { ...YARD.center };
  yard.update(1 / 60, state);
  const drones = state.entityList.filter(e => e.alive && e.data?.practiceYardTarget);
  assert.equal(drones.length, 3);
  assert.equal(new Set(drones.map(d => d.pos.z)).size, 1, 'three free masses in a row');
  assert.ok(drones.every(d => d.physicsBody.dynamic && d.vel.x === 0 && d.vel.z === 0));
  const kernel = getCombatKernel(ctx);
  const hit = kernel.routeDamage({ attackerId: player.id, targetId: drones[0].id,
    packet: scalarHitToDamagePacket({ damage: 1000, damageType: 'kinetic', pos: { ...drones[0].pos } }) });
  assert.equal(hit.ok, true);
  assert.equal(state.ui.trackedMissionId, job.id);
  assert.equal(state.missions.active.find(m => m.id === job.id)?.status, 'active');
  assert.equal(state.nav.waypoint?.missionId, job.id, 'successful trial gives the marker back');
  assert.equal(state.player.credits, balance);
  assert.equal(state.player.pilot.xp, xp);
  assert.equal(JSON.stringify(state.player.practiceYard), records);
});

test('a spare does not interrupt launch and a real fitting chooses its own target layout', () => {
  const ship = { fittings: [] };
  const state = { player: { ownedShips: [ship], moduleInventory: [{ defId: 'mod_bank_shot' }] },
    ui: { dockedStationId: 'station_helios' } };
  const before = departureRig(state);
  assert.equal(departureTrial(state, before), null);
  for (const [rig, lane] of [['mod_bank_shot', 'bank'], ['mod_piercing_core', 'pierce'],
    ['mod_incendiary_payload', 'volley'], ['mod_twin_mount_mk1', 'volley']]) {
    ship.fittings[0] = rig;
    assert.equal(departureTrial(state, before), lane);
    assert.equal(YARD.trials[lane].offsets.length, YARD.drills.length);
  }
  state.ui.dockedStationId = 'station_ceres';
  assert.equal(departureTrial(state, before), null);

  // The throw lane answers to pilot ranks, not fittings: a newly fitted mind
  // rank after arrival offers the throw layout.
  state.ui.dockedStationId = 'station_helios';
  ship.fittings[0] = null;
  state.player.moduleInventory = [];
  state.player.pilot = { schema: 1, xp: 0, level: 1, points: {}, nodes: [], banked: 0, fitted: {}, granted: [] };
  const mindArrival = departureRig(state);
  assert.equal(departureTrial(state, mindArrival), null);
  state.player.pilot.fitted.conjurer_wide_mind_rank = 1;
  assert.equal(departureTrial(state, mindArrival), 'throw');
  assert.equal(YARD.trials.throw.offsets.length, YARD.drills.length);

  // The offer answers to CHANGE since arrival, not to what is fitted: a rig
  // already fitted at the snapshot earns no interruption until it changes.
  state.player.pilot.fitted = {};
  ship.fittings[0] = 'mod_bank_shot';
  const fittedArrival = departureRig(state);
  assert.equal(departureTrial(state, fittedArrival), null,
    'an unchanged fitted rig offers nothing');
  ship.fittings[0] = 'mod_piercing_core';
  assert.equal(departureTrial(state, fittedArrival), 'pierce',
    'the changed lane is offered, not the already-fitted one');
});
