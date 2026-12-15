import assert from 'node:assert/strict';
import test from 'node:test';
import { campaignStore } from './helpers/campaignStore.mjs';
import { openPlayerProfile } from '../src/save/store/playerProfile.js';
import { PROFILE_SETTINGS_KEY as key } from '../src/core/graphicsProfileBootstrap.js';
import { saveWriterHarness } from './helpers/save-worker-bundle.mjs';

test('a failed player record write reports the failure and a later successful receipt clears it', async t => {
  const { request } = await campaignStore(t);
  let refuse = true;
  const { host } = saveWriterHarness(t, { transport: msg => {
    if (msg.op === 'write' && refuse) throw new Error('storage unavailable');
    return request(msg);
  } });
  const profile = openPlayerProfile(host, 'test');
  await profile.ready;
  let warning;
  profile.onWriteError = error => { warning = error.message; };
  profile.setItem(key, '{"settings":{"uiScale":1.3}}');
  assert.equal((await profile.flush()).ok, false);
  assert.equal(warning, 'storage unavailable');
  refuse = false;
  assert.ok((await profile.flush()).ok);
  assert.equal(profile.failures.size, 0);
});
