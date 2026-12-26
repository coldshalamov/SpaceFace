import assert from 'node:assert/strict';
import test from 'node:test';
import { campaignFlight } from './helpers/campaignStore.mjs';
import { takeCheckpointTow } from './helpers/checkpoint-flight.mjs';

test('a remote tow ticket recovers its site on return even without the old deferred-spawn flag', async t => {
  // f736857731 (SAVE-S2) routes slot writes through the campaign file store.
  const h = await campaignFlight(t);
  const { sim, state, jobs, save } = h;
  const ticket = takeCheckpointTow(h);
  assert.deepEqual(ticket.targetEntityIds, []);
  delete ticket.needsTargets; // old remote ticket
  assert.ok(await save.save('remote'));
  assert.ok(await save.load('remote'));
  const enter = () => {
    state.world.currentSectorId = ticket.destSectorId;
    sim.bus.emit('sector:enter', { sectorId: ticket.destSectorId });
  };
  const cores = () => state.entityList.filter(e => e.alive && e.data?.missionId === ticket.id && e.data.physicalRole === 'slag_core');
  assert.equal(cores().length, 0);
  enter();
  assert.equal(cores().length, 1);
  const core = cores()[0];
  const recordId = core.data.worldRecordId;
  assert.equal(state.nav.waypoint.targetEntityId, core.id);
  core.pos.x += 49;
  const position = { ...core.pos };
  assert.ok(await save.save('onsite'));
  assert.ok(await save.load('onsite'));
  enter();
  assert.equal(cores().length, 1);
  const restored = cores()[0];
  assert.deepEqual({ ...restored.pos }, position);
  assert.equal(restored.data.worldRecordId, recordId);
  assert.equal(state.nav.waypoint.targetEntityId, restored.id);
  sim.spawn({ type: 'station', pos: { x: 80, z: 40 }, radius: 40,
    data: { stationId: ticket.destStationId, dockRadius: 80 } });
  Object.assign(restored.pos, jobs._missionBerthPos(state.missions.active.find(m => m.id === ticket.id)));
  sim.bus.emit('dock:docked', { stationId: ticket.destStationId });
  assert.equal(state.missions.active.some(m => m.id === ticket.id), false);
  assert.equal(state.missions.receipts.filter(r => r.missionId === ticket.id && r.outcome === 'completed').length, 1);
});
