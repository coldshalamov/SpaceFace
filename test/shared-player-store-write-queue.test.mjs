import assert from 'node:assert/strict';
import test from 'node:test';
import { campaignStore } from './helpers/campaignStore.mjs';
import { openPlayerProfile } from '../src/save/store/playerProfile.js';
import { PROFILE_SETTINGS_KEY as key } from '../src/core/graphicsProfileBootstrap.js';
import { createSaveFileStore } from '../src/save/store/saveFileStore.js';

test('quit waits for a profile write and can retry after a failed receipt', async t => {
  const { request } = await campaignStore(t);
  let offline = true;
  const profile = openPlayerProfile(createSaveFileStore(msg => {
    if (offline && msg.op === 'write') throw new Error('disk full');
    return request(msg);
  }), 'test');
  await profile.ready;
  profile.setItem(key, '{"settings":{"uiScale":1.25}}');
  assert.deepEqual(await profile.flush(), { ok: false, reason: 'disk full' });
  offline = false;
  assert.deepEqual(await profile.flush(), { ok: true });
  assert.equal(profile.failures.size, 0);
});
