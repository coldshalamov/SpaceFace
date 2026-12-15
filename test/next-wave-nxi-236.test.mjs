import assert from 'node:assert/strict';
import test from 'node:test';
import { campaignStore } from './helpers/campaignStore.mjs';
import { openPlayerProfile } from '../src/save/store/playerProfile.js';
import { PROFILE_SETTINGS_KEY as key } from '../src/core/graphicsProfileBootstrap.js';
import { createSaveFileStore } from '../src/save/store/saveFileStore.js';

test('the second settings change during a disk write owns the newest generation', async t => {
  const { request, store } = await campaignStore(t);
  const first = Promise.withResolvers(), release = Promise.withResolvers();
  const profile = openPlayerProfile(createSaveFileStore(async msg => {
    if (msg.op === 'write' && msg.expectedGeneration === null) {
      first.resolve();
      await release.promise;
    }
    return request(msg);
  }), 'test');
  await profile.ready;
  profile.setItem(key, '{"settings":{"locale":"en-US"}}');
  await first.promise;
  profile.setItem(key, '{"settings":{"locale":"es-ES"}}');
  release.resolve();
  assert.ok((await profile.flush()).ok);
  const latest = await store.profile().read('settings');
  assert.equal(latest.header.generation, 2);
  assert.equal(new TextDecoder().decode(latest.payload), profile.getItem(key));
});
