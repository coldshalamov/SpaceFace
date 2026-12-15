import test from 'node:test';
import assert from 'node:assert/strict';
import { campaignStore } from './helpers/campaignStore.mjs';
import { saveWriterHarness } from './helpers/save-worker-bundle.mjs';
import { createSimTestHost } from '../src/testing/simTestHost.js';

test('a quota failure at the file host preserves the primary, backup and other slots', async t => {
  const { store, request } = await campaignStore(t);
  let full = false;
  const { host } = saveWriterHarness(t, { transport: call => {
    if (full && call.op === 'write') throw new Error('QuotaExceededError');
    return request(call);
  } });
  const h = await createSimTestHost({ initExtra: { savePort: host.connect({ kind: 'campaigns' }).port } });
  t.after(h.dispose);
  const save = h.registry.get('save');
  const failures = [], successes = [];
  h.bus.on('save:error', row => failures.push(row));
  h.bus.on('save:completed', row => successes.push(row));
  for (const slot of ['quick', 'quick', 'auto', 'manual']) assert.ok(await save.saveAsync(slot));
  const folder = store.campaign(successes[0].campaignId);
  const bytes = async () => Promise.all([folder.raw('quick'), folder.readBackup('quick'),
    folder.raw('auto'), folder.raw('manual')]);
  const before = await bytes();
  full = true;
  for (const slot of ['quick', 'auto', 'manual']) assert.equal(await save.saveAsync(slot), false);
  assert.deepEqual(failures.map(row => row.reason), ['quota', 'quota', 'quota']);
  assert.equal(successes.length, 4);
  assert.deepEqual(await bytes(), before);
  full = false;
  assert.ok(await save.saveAsync('quick'));
  assert.equal((await folder.read('quick')).header.generation, 3);
  assert.equal((await folder.readBackup('quick')).header.generation, 2);
});
