import assert from 'node:assert/strict';
import test from 'node:test';

import { createSimulation } from '../src/core/sim.js';
import { mining } from '../src/systems/mining.js';
import { salvage } from '../src/systems/salvage.js';
import { world } from '../src/systems/world.js';
import { insertFarActor, promoteFarActor } from '../src/world/farActorTable.js';
import { entityHasDurableMarkers } from '../src/world/worldRecords.js';

const IO = 'sector_io_reach';
const NEXT = 'sector_tethys_junction';

function visit(t) {
  // This seed rolls a communicator followed by a debris wreck with a sorting pocket.
  const sim = createSimulation({ seed: 17, systems: [world, salvage, mining] });
  t.after(() => sim.dispose());
  const { state } = sim;
  state.mode = 'flight';
  const enter = (sectorId) => {
    state.world.currentSectorId = sectorId;
    sim.bus.emit('sector:enter', { sectorId });
  };
  enter(IO);
  const points = state.salvage.points.filter((p) => p.zoneId === 'zone_io_derelict');
  assert.equal(points.length, 2);
  const [communicator, debris] = points.map((point) => state.entities.get(point.entityId));
  assert.ok(communicator.data.wreckMissionId);
  const pocket = state.salvage.sortPockets.find((p) => p.wreckId === debris.id);
  assert.ok(pocket);
  const player = sim.spawn({ type: 'ship', team: 0, pos: { ...debris.pos }, radius: 6, hull: 100 });
  state.playerId = player.id;
  const original = { ...debris.data.salvagePool };
  sim.registry.get('mining')._drainWreck(player, debris, 18, 3);
  assert.notDeepEqual(debris.data.salvagePool, original);
  assert.ok(debris.alive);
  const remaining = { ...debris.data.salvagePool };
  enter(NEXT);
  assert.ok(!state.salvage.points.some((p) => p.sectorId === IO));
  return { sim, state, enter, points, communicator, debris, pocket, original, remaining };
}

function onlyWreck(state, point) {
  // The sorting ring and cradle carry the same point id as the host.
  const hosts = state.entityList.filter((e) => e.alive && e.type === 'wreck'
    && e.data?.salvagePointId === point.id && !e.data.sortPocketId);
  assert.equal(hosts.length, 1, point.id);
  const replanned = state.salvage.points.find((p) => p.id === point.id);
  assert.equal(replanned.entityId, hosts[0].id);
  assert.equal(replanned.wreckMissionId, point.wreckMissionId);
  return hosts[0];
}

test('returning to resident Io keeps the communicator, partially drained wreck and its one sorting pocket', (t) => {
  const { state, enter, points, communicator, debris, pocket, remaining } = visit(t);
  enter(IO);
  assert.equal(onlyWreck(state, points[0]), communicator);
  assert.equal(onlyWreck(state, points[1]), debris);
  assert.deepEqual(debris.data.salvagePool, remaining);
  assert.deepEqual(state.salvage.sortPockets, [pocket]);
  const cores = state.entityList.filter((e) => e.alive && e.type === 'payload' && e.data.sortPocketId === pocket.id);
  assert.deepEqual(cores.map((e) => e.id), [pocket.coreId]);
});

test('demoting Io culls its salvage wrecks and replans one fresh body per point', (t) => {
  const { sim, state, enter, points, communicator, debris, original } = visit(t);
  for (const wreck of [communicator, debris]) {
    assert.equal(wreck.data.homeSectorId, IO);
    assert.equal(wreck.data.sectorId, IO);
    assert.equal(entityHasDurableMarkers(wreck, state.playerId), false);
  }
  sim.registry.get('world')._despawnEntitiesForSector(IO);
  assert.ok(!state.entities.has(communicator.id));
  assert.ok(!state.entities.has(debris.id));
  enter(IO);
  onlyWreck(state, points[0]);
  assert.deepEqual(onlyWreck(state, points[1]).data.salvagePool, original);
});

test('a dormant host returning from the far actor table cannot double up beside its sorting debris', (t) => {
  const { sim, state, enter, points, debris, remaining } = visit(t);
  const row = insertFarActor(state, debris, state.simTime, sim.helpers);
  sim.helpers.removeEntity(debris.id, { immediate: true, reason: 'virtualize' });
  enter(IO);
  const promoted = promoteFarActor(state, row.id, sim.helpers);
  assert.equal(onlyWreck(state, points[1]), promoted);
  assert.deepEqual(promoted.data.salvagePool, remaining);
});
