import assert from 'node:assert/strict';
import test from 'node:test';
import { bootSimHost } from '../scripts/test-kit/simHost.mjs';
import { LANTERN_WARD_RECORD_IDS as IDS } from '../src/data/lanternWardHardware.js';
import { advanceJobClock, NPC_JOB_PHASE } from '../src/systems/npcJobs.js';
import { LANTERN_WARD_ACTOR_ROLES } from '../src/world/lanternWardActors.js';

test('Continue rebinds the Ward crews after their carrier routes finish, before another work tick', async t => {
  const host = await bootSimHost({ seed: 47 });
  t.after(() => host.dispose());
  await host.enterFlight({ steps: 30 });
  const { state, registry } = host;
  const crews = () => LANTERN_WARD_ACTOR_ROLES.map(role =>
    state.entityList.find(entity => entity.alive && entity.data?.worldRecordId === IDS[role]));
  const ids = LANTERN_WARD_ACTOR_ROLES.map(role => 'job:' + IDS[role]);
  assert.deepEqual(crews().map(entity => entity?.data?.jobId), ids);
  for (const id of ids) {
    const entry = state.npcJobs.byId[id];
    assert.ok(entry.control, id);
    // Run only the three job clocks through the long campaign's 200 s window.
    // The real work controller holds each carrier beyond its short freight run.
    advanceJobClock(entry.job, 200);
    assert.equal(entry.job.phase, NPC_JOB_PHASE.COMPLETE);
  }
  const reload = async () => {
    const envelope = JSON.parse(JSON.stringify(registry.get('save').serialize('ward-reload')));
    assert.equal((await host.reload(envelope, 'ward-reload')).ok, true);
  };
  await reload();
  const restored = crews();
  assert.deepEqual(restored.map(entity => entity?.data?.jobId), ids);
  for (const [index, entity] of restored.entries()) {
    const entry = state.npcJobs.byId[ids[index]];
    assert.equal(entry.worldRecordId, entity.data.worldRecordId);
    assert.equal(entry.entityId, entity.id);
    assert.ok(entry.entityRef === entity);
    assert.equal(entry.job.phase, NPC_JOB_PHASE.COMPLETE);
    assert.ok(!entry.control, 'a saved job is not a live control lease');
  }
  await host.step(6);
  for (const [index, entity] of restored.entries()) {
    const entry = state.npcJobs.byId[ids[index]];
    assert.equal(entry.control?.claimedEntityId, entity.id, ids[index]);
    assert.equal(entry.control?.claimedPhase, NPC_JOB_PHASE.COMPLETE);
  }

  // An ended assignment or a different freight job on the same craft must
  // still retire. Neither the job tag nor a matching hull alone proves custody.
  delete restored[0].data.itinerary.lanternWard.workLease;
  delete state.npcJobs.byId[ids[1]].job.payload.lanternWard;
  await reload();
  assert.deepEqual(crews().map(entity => entity.data.jobId ?? null), [null, null, ids[2]]);
  assert.ok(!state.npcJobs.byId[ids[0]] && !state.npcJobs.byId[ids[1]]);
});
