import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimulation } from '../src/core/sim.js';
import { physics } from '../src/core/physics.js';
import { starterById } from '../src/data/newGameDefaults.js';
import { fittingsFromDefaultModules } from '../src/systems/ships.js';
import { missions } from '../src/systems/missions.js';
import { flightV3 } from '../src/systems/flightV3.js';
import { lawSecurity, isLawProtectedBody } from '../src/systems/lawSecurity.js';
import { objectiveText } from '../src/ui/sim/missionRecap.js';

function accept(t) {
  const sim = createSimulation({ seed: 4242, systems: [missions, flightV3, physics, lawSecurity] });
  t.after(() => sim.dispose());
  const { state, bus } = sim;
  const owner = sim.registry.get('missions');
  state.mode = 'flight';
  state.settings.gameplay.physicsBackend = 'rapier-dynamic';
  state.world.currentSectorId = 'sector_helios_prime';
  state.player.credits = 5000;
  const player = sim.spawn({ type: 'ship', team: 0, pos: { x: 0, z: 0 }, hull: 90, hullMax: 90, radius: 10 });
  state.playerId = player.id;
  const starter = starterById('starter_wasp');
  state.player.ownedShips = [{ defId: starter.shipId, fittings: fittingsFromDefaultModules(starter.shipId, starter.fittedModules) }];
  state.player.activeShipIndex = 0;
  state.missions.starterJobStep = { starter_wasp: 1 };
  const paid = [];
  bus.on('economy:grantCredits', p => { if (p.reason?.startsWith('mission:')) paid.push(p.amount); });
  const offer = owner.ensureBoard('station_helios').slots.find(row => row.params?.starterJobId === 'starter_wasp');
  // Brief rewritten in plain words (ff4e6ed113): the hauler is named, "civilian" is gone.
  assert.match(offer.brief, /hauler/);
  assert.equal(owner.acceptMission(offer.id), true);
  const mission = state.missions.active.find(m => m.params?.starterJobId === 'starter_wasp');
  const mark = state.entities.get(mission.targetEntityIds[0]);
  const merchant = state.entityList.find(e => e.data?.name === 'Wide Berth');
  assert.equal(mark.data.name, 'Joss Wire');
  assert.ok(merchant && isLawProtectedBody(merchant));
  assert.deepEqual(mission.targetEntityIds, [mark.id]);
  assert.equal(owner._missionWaypoint(mission).targetEntityId, mark.id);
  assert.match(objectiveText(mission), /Flank Joss Wire or fire/);
  const dx = mark.pos.x - player.pos.x, dz = mark.pos.z - player.pos.z;
  const distance = Math.hypot(dx, dz);
  assert.ok(Math.abs(dx * (merchant.pos.z - player.pos.z) - dz * (merchant.pos.x - player.pos.x)) / distance < merchant.radius);
  assert.ok(Math.hypot(merchant.pos.x - player.pos.x, merchant.pos.z - player.pos.z) < distance);
  return { sim, state, bus, owner, mission, mark, merchant, player, paid, ux: dx / distance, uz: dz / distance };
}

function settle(h, weaponId) {
  const { owner, mission, bus, player, mark, merchant, state, paid } = h;
  const receipt = { id: mark.id, killerId: player.id, weaponId };
  bus.emit('entity:killed', receipt);
  bus.emit('entity:killed', receipt);
  assert.deepEqual(paid, [720]);
  assert.equal(state.missions.starterJobStep.starter_wasp, 2);
  assert.notEqual(state.nav?.waypoint?.targetEntityId, mark.id);
  assert.equal(owner._missionWaypoint(mission), null);
  assert.ok(merchant.alive);
  assert.equal(merchant.data.ai.passive, false);
}

test('a Wasp closing round the stern flushes the mark early and can still finish with the plate', t => {
  const h = accept(t);
  const { player, merchant, mark, owner, mission, state, ux, uz } = h;
  player.pos.x = merchant.pos.x - uz * 110;
  player.pos.z = merchant.pos.z + ux * 110;
  owner._armAcceptedCombatTargets(mission, state);
  assert.equal(mark.data.ai.passive, false);
  assert.equal(mark.data.combat.targetId, player.id);
  settle(h, 'mod_ram_plate');
});

test('holding the long lane lets the physical freighter turn clear for a pulse shot', async t => {
  const h = accept(t);
  const { sim, player, merchant, mark, ux, uz } = h;
  player.pos.x = merchant.pos.x - ux * 500;
  player.pos.z = merchant.pos.z - uz * 500;
  const initialHeading = merchant.rot;
  assert.equal(await sim.registry.get('physics').prepareBackend(h.state), true);
  sim.step();
  assert.equal(mark.data.ai.passive, true);
  assert.ok(Math.abs(merchant.data.intent.aimAngle - initialHeading) > 1);
  for (let i = 0; i < 200; i++) sim.step();
  assert.equal(mark.data.ai.passive, false);
  assert.notEqual(merchant.rot, initialHeading, 'flight actually turns the merchant');
  assert.ok(Math.abs(ux * (merchant.pos.z - player.pos.z) - uz * (merchant.pos.x - player.pos.x)) > merchant.radius,
    'the physical civilian clears the original sightline');
  settle(h, 'wpn_pulse_laser_s');
});

test('hitting the civilian in the station ring uses the existing witnessed-assault path and never pays', t => {
  const { sim, player, merchant, state, owner, mission, bus, paid } = accept(t);
  const station = sim.spawn({ type: 'station', team: 2, factionId: 'faction_scn', radius: 80,
    pos: { x: merchant.pos.x + 240, z: merchant.pos.z }, data: { stationId: 'station_helios', dockRadius: 120 } });
  state.world.activeSector = { stations: [station] };
  const hits = [];
  bus.on('law:witnessedAssault', p => hits.push(p));
  bus.emit('combat:damage', { attackerId: player.id, targetId: merchant.id, applied: 6 });
  assert.equal(hits[0]?.victimId, merchant.id);
  assert.deepEqual(paid, []);
  assert.equal(owner.abandonMission(mission.id), true);
  assert.ok(merchant.alive && !merchant.data.ai.passive);
});
