import assert from 'node:assert/strict';
import test from 'node:test';

import { combatTickEntitySource, getCombatKernel } from '../src/combat/kernel.js';
import { core } from '../src/core/coreSystem.js';
import { queryTagged } from '../src/core/entityQuery.js';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { ARCHIVE_TAG } from '../src/systems/faction_archive.js';
import { missionSpawningOps } from '../src/systems/missionSpawningOps.js';
import { survivalArena } from '../src/systems/survivalArena.js';
import { world } from '../src/systems/world.js';
import { insertFarActor, promoteFarActor } from '../src/world/farActorTable.js';
import { resolveFarEncounters } from '../src/world/farEncounterOutcomes.js';

function setup() {
  const state = createGameState(2930);
  state.mode = 'flight';
  state.world.currentSectorId = 'sector_helios_prime';
  const ctx = { state, bus: createBus(), helpers: {}, registry: null };
  core.init(ctx);
  const kernel = getCombatKernel(ctx);
  const spawn = (type, x, options = {}) => ctx.helpers.spawnEntity({
    type, pos: { x, z: 0 }, vel: { x: 0, z: 0 }, radius: 10,
    mass: 20, hull: 100, hullMax: 100, collides: true, team: 1, ...options,
  });
  state.playerId = spawn('ship', 0).id;
  return { state, ctx, kernel, spawn };
}

function assertTetherAnchor(runtime) {
  assert.equal(runtime.profileId, 'combat_profile_tether_anchor');
  assert.ok(runtime.sockets.socket_tether_anchor.tags.includes('tether'));
}

test('quiet Foundry walls stay outside the roster and can still catch fire on impact', () => {
  const { state, ctx, kernel, spawn } = setup();
  const arena = Object.assign(Object.create(survivalArena), { state, ctx });
  const wall = arena._spawnRoomSolid({ id: 'wall', kind: 'block', levelBox: { hx: 4, hz: 4 },
    pos: { x: 300, z: 0 } }, 'wall', { clearPilot: false });
  assert.equal(state.combat.entities[wall.id], undefined, 'a wall starts without a station combat record');
  const shutter = arena._spawnRoomSolid({ id: 'shutter', dynamic: true, pos: { x: 330, z: 0 } },
    'shutter', { clearPilot: false });
  const desk = spawn('station', 350, { data: { stationId: 'station_helios' } });
  const combat = combatTickEntitySource(state);
  assert.ok(!combat.includes(wall));
  assert.ok(combat.includes(shutter));
  assert.ok(combat.includes(desk));
  assert.deepEqual(queryTagged(state, ARCHIVE_TAG), [desk]);

  const rock = spawn('asteroid', 295, { team: 2 });
  assert.ok(kernel.routeDamage({ attackerId: state.playerId, targetId: rock.id, packet: {
    flags: { allowAnyTarget: true }, statuses: [{ id: 'status_burning' }],
  } }).ok);
  state.tick++;
  kernel.prePhysics(1 / 60);
  ctx.bus.emit('tether:broken', {
    actorId: state.playerId, targetId: rock.id, targetGeneration: rock.occupantGeneration,
    attachmentId: 'att_000001', reason: 'tether_cut',
  });
  ctx.bus.emit('physics:impact', {
    consequenceKernelVersion: 1, tick: state.tick, preSolveClosingSpeed: 120, aId: rock.id, bId: wall.id,
    aGeneration: rock.occupantGeneration, bGeneration: wall.occupantGeneration,
  });
  state.tick++;
  kernel.prePhysics(1 / 60);
  assert.ok(state.combat.entities[wall.id].statuses.status_burning);
});

test('world and mission reuse paths re-key live hulls and refresh their tether profiles immediately', () => {
  const { state, kernel, spawn } = setup();
  const owner = Object.assign(Object.create(world), { state });
  const sector = { id: state.world.currentSectorId };
  const tug = spawn('ship', 300, { collides: false });
  const hulk = spawn('anomaly', 330, { collides: false });
  const signal = spawn('ship', 360);
  kernel.prePhysics(1 / 60); // The existing ships have standard hull books and the roster is cached.
  assert.equal(state.combat.entities[tug.id].profileId, 'combat_profile_standard_ship');
  const classifiableBefore = state.entityIndex.classifiableVersion;

  const authored = { id: 'tug', name: 'Tug', radius: 10, physicalBody: { mass: 25 } };
  owner._decoratePhysicalOneOff(tug, authored, sector, 'wr_tug', 'worldOneOff:tug');
  owner._decorateBerthConsign(hulk, { id: 'berth', hulk: { radius: 10, mass: 25 } }, sector, 'wr_berth', 'berth:hulk');
  const mission = { params: { poiSignalFollowup: { targetType: 'anomaly', targetLabel: 'Scan target' } } };
  assert.equal(missionSpawningOps._configurePoiSignalTarget.call({ state }, signal, mission), true);
  const roster = combatTickEntitySource(state);
  for (const wreck of [tug, hulk]) {
    assert.equal(wreck.type, 'wreck');
    assert.ok(state.entityIndex.byType.get('wreck').has(wreck) && roster.includes(wreck));
    assertTetherAnchor(state.combat.entities[wreck.id]);
  }
  assert.equal(signal.type, 'anomaly');
  assert.ok(!state.entityIndex.shipLike.includes(signal) && !roster.includes(signal));
  assert.ok(state.entityIndex.classifiableVersion > classifiableBefore);
});

test('a ship lost in a far encounter promotes into the live roster as a tether anchor', () => {
  const { state, ctx, kernel, spawn } = setup();
  const pirate = spawn('ship', 12000, { data: { trafficRole: 'pirate' } });
  const trader = spawn('ship', 12010, { team: 2, data: { trafficRole: 'hauler' } });
  const shelved = [pirate, trader].map((ship) => {
    const row = insertFarActor(state, ship, state.simTime);
    ctx.helpers.removeEntity(ship.id, { immediate: true, reason: 'virtualize' });
    return row;
  });

  assert.equal(resolveFarEncounters(state, 0), 0);
  state.simTime = shelved[0].nextEventAtT;
  assert.equal(resolveFarEncounters(state, state.simTime), 1);
  const loser = shelved.find((row) => row.type === 'wreck');
  assert.ok(loser);
  assert.ok(!combatTickEntitySource(state).includes(loser));
  const wreck = promoteFarActor(state, loser.id, ctx.helpers);
  assert.ok(wreck && combatTickEntitySource(state).includes(wreck));
  assertTetherAnchor(kernel.inspect({ entityId: wreck.id }).entity.combat);
});
