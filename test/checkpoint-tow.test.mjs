import assert from 'node:assert/strict';
import test from 'node:test';
import { checkpointFlight, takeCheckpointTow } from './helpers/checkpoint-flight.mjs';
import { campaignStore } from './helpers/campaignStore.mjs';
import { createAttachmentService } from '../src/combat/attachments.js';
import { createCombatCatalog, ensureCombatState } from '../src/combat/runtime.js';
import { tetherGameplay } from '../src/systems/tetherGameplay.js';

async function towing(t) {
  const h = checkpointFlight(t, [tetherGameplay]);
  // Real campaign slot storage (same injection as campaignFlight/rescued-worker-flight):
  // without helpers.saveFileStore the save lane has nowhere to write slot bytes, so
  // save() acceptance is hollow and load() finds no save. Durability is awaited via
  // saveAsync at the call sites that assert on slot contents.
  h.save.helpers.saveFileStore = (await campaignStore(t)).store;
  const { sim, state } = h;
  state.world.currentSectorId = 'sector_ceres_belt';
  const job = takeCheckpointTow(h);
  const core = state.entities.get(job.targetEntityIds[0]);
  const pilot = state.entities.get(state.playerId);
  Object.assign(pilot.pos, { x: core.pos.x - 150, z: core.pos.z });
  Object.assign(core.vel, { x: 17, z: 2 });
  ensureCombatState(state);
  const service = createAttachmentService({ state, catalog: createCombatCatalog(), bus: sim.bus,
    helpers: { combatPhysics: { createAttachment: input => ({ id: input.attachmentId }) } } });
  const result = service.create({ defId: 'tether_standard', ownerId: pilot.id, targetId: core.id,
    sourceWorld: { ...pilot.pos }, targetWorld: { ...core.pos }, restLength: 150 });
  assert.ok(result.ok, result.reason);
  const line = sim.registry.get('tetherGameplay');
  line._adoptExisting(service, state);
  line._mirror(state, core.id, 0, result.attachment.restLength);
  sim.bus.emit('tether:latched', { ownerId: pilot.id, targetId: core.id, attachmentId: result.attachment.id });
  assert.equal(job.params.latchedTargetId, core.id);
  return { ...h, core, job, attachment: result.attachment };
}

test('Continue retains one moving slag core and the same length without replaying the latch', async t => {
  const { sim, state, save, core, attachment } = await towing(t);
  const velocity = { ...core.vel }, length = attachment.restLength;
  const key = core.data.worldRecordId;
  let latches = 0;
  sim.bus.on('tether:latched', () => latches++);
  const pos = { x: core.pos.x, z: core.pos.z };
  for (let cycle = 0; cycle < 2; cycle++) {
    assert.ok(await save.saveAsync('tow'));
    assert.ok(await save.load('tow'));
    const job = state.missions.active.find(m => m.type === 'tow_recovery');
    const actual = state.entities.get(job.targetEntityIds[0]);
    assert.equal(actual.data.worldRecordId, key);
    assert.deepEqual({ ...actual.vel }, velocity);
    assert.equal(state.player.tether.targetId, actual.id);
    assert.equal(job.params.latchedTargetId, actual.id);
    assert.equal(job.params.latchedRole, 'slag_core');
    const restored = state.combat.attachments.byId[attachment.id];
    assert.equal(restored.ownerId, state.playerId);
    assert.deepEqual({ x: actual.pos.x, z: actual.pos.z }, pos);
    assert.equal(restored.targetId, actual.id);
    assert.equal(restored.targetGeneration, actual.occupantGeneration);
    assert.equal(restored.restLength, length);
    assert.equal(latches, 0);
  }
});

test('a lost save endpoint cannot hand the old line to the reposted mission core', async t => {
  const { state, save, core, attachment } = await towing(t);
  const data = save.serializeData();
  data.entities.persistent = data.entities.persistent.filter(e => e.id !== core.id);
  const oldJob = data.missions.active.find(m => m.type === 'tow_recovery');
  Object.assign(oldJob.params, { latchedRole: 'slag_core', latchedTargetId: core.id });
  save.loadEnvelope({fmt:'spaceface-save',version:state.meta.version,data:data}, 'lost');
  const job = state.missions.active.find(m => m.type === 'tow_recovery');
  assert.equal(job.params.latchedTargetId, null);
  assert.equal(job.params.latchedRole, null);
  assert.equal(state.player.tether.active, false);
  assert.equal(state.combat.attachments.byId[attachment.id], undefined);
  assert.equal(job.targetEntityIds.length, 1);
  assert.equal(state.nav.waypoint.targetEntityId, job.targetEntityIds[0]);
});
