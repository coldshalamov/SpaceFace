import assert from 'node:assert/strict';
import test from 'node:test';
import { campaignStore } from './helpers/campaignStore.mjs';
import { openPlayerProfile } from '../src/save/store/playerProfile.js';
import { listCampaignSlots } from '../src/save/saveSlots.js';
import { createSaveFileStore } from '../src/save/store/saveFileStore.js';

test('Adventure discovery completes independently of an unsettled profile read', async t => {
  const { request } = await campaignStore(t);
  const gate = Promise.withResolvers();
  const store = createSaveFileStore(msg => msg.kind === 'profile' && msg.op === 'read' ? gate.promise : request(msg));
  const profile = openPlayerProfile(store, 'test');
  try {
    assert.deepEqual(await listCampaignSlots(store), {});
  } finally {
    gate.resolve(null);
    await profile.ready;
  }
});
