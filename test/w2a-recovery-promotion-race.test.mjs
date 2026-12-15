import assert from 'node:assert/strict';
import test from 'node:test';
import { campaignStore } from './helpers/campaignStore.mjs';
import { openPlayerProfile } from '../src/save/store/playerProfile.js';
import { clearSwarmResume, swarmResumeFor, writeSwarmResume } from '../src/systems/survivalRecords.js';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';

test('a resumed backup cannot be cleared over a newer checkpoint in another shell', async t => {
  const { root, store } = await campaignStore(t);
  const first = openPlayerProfile(store, 'test');
  await first.ready;
  const record = wave => ({ wave, seed: 4, ship: { defId: 'ship_kestrel' }, run: { wave: wave - 1 } });
  for (const wave of [2, 3]) {
    assert.ok(writeSwarmResume(record(wave), first));
    assert.ok((await first.flush()).ok);
  }
  await writeFile(join(root, 'swarm', 'resume.sfs'), 'torn');
  const recovery = openPlayerProfile(store, 'test');
  await recovery.ready;
  assert.equal(swarmResumeFor(null, recovery).wave, 2);
  const current = openPlayerProfile(store, 'test');
  await current.ready;
  assert.ok(writeSwarmResume(record(4), current));
  assert.ok((await current.flush()).ok);
  clearSwarmResume(recovery);
  assert.equal((await recovery.flush()).ok, false);
  const fresh = openPlayerProfile(store, 'test');
  await fresh.ready;
  assert.equal(swarmResumeFor(null, fresh).wave, 4);
});

test('a stale close cannot clear a different run after delete and recreate', async t => {
  const { store } = await campaignStore(t);
  const current = openPlayerProfile(store, 'test');
  await current.ready;
  const record = seed => ({ wave: 2, seed, ship: { defId: 'ship_kestrel' }, run: { wave: 1 } });
  assert.ok(writeSwarmResume(record(1), current));
  assert.ok((await current.flush()).ok);
  const stale = openPlayerProfile(store, 'test');
  await stale.ready;
  clearSwarmResume(current);
  assert.ok((await current.flush()).ok);
  assert.ok(writeSwarmResume(record(2), current));
  assert.ok((await current.flush()).ok);
  clearSwarmResume(stale);
  assert.equal((await stale.flush()).ok, false);
  assert.equal((await stale.flush()).ok, true, 'the second close can proceed after the warning');
  assert.equal(swarmResumeFor(null, stale).seed, 2);
  const fresh = openPlayerProfile(store, 'test');
  await fresh.ready;
  assert.equal(swarmResumeFor(null, fresh).seed, 2);
});
