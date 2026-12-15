import assert from 'node:assert/strict';
import test from 'node:test';
import { campaignStore } from './helpers/campaignStore.mjs';
import { openPlayerProfile } from '../src/save/store/playerProfile.js';
import { PROFILE_SETTINGS_KEY as key } from '../src/core/graphicsProfileBootstrap.js';
import { createSaveFileStore } from '../src/save/store/saveFileStore.js';

test('a failed profile read never grants permission to overwrite unread settings', async t => {
  const { request, store } = await campaignStore(t);
  const profile = openPlayerProfile(createSaveFileStore(msg => {
    if (msg.op === 'read' && msg.slot === 'settings') throw new Error('permission denied');
    return request(msg);
  }), 'test');
  await profile.ready;
  assert.equal(profile.getItem(key), null);
  const warnings = [];
  profile.onWriteError = error => warnings.push(error.message);
  profile.setItem(key, '{"settings":{"uiScale":1.25}}');
  assert.deepEqual(await profile.flush(), { ok: false, reason: 'permission denied' });
  assert.ok(warnings.includes('permission denied'));
  assert.equal(await store.profile().read('settings'), null);
});
