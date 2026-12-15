import assert from 'node:assert/strict';
import test from 'node:test';
import { campaignStore } from './helpers/campaignStore.mjs';
import { openPlayerProfile } from '../src/save/store/playerProfile.js';
import { PROFILE_SETTINGS_KEY as key } from '../src/core/graphicsProfileBootstrap.js';
import { browserSaveRoots } from '../scripts/lib/saveFileHost.cjs';
import { join } from 'node:path';

test('a launcher override owns one save root and a blank dev launch stays isolated', async t => {
  const { root, store } = await campaignStore(t);
  assert.equal(browserSaveRoots({ SPACEFACE_PLAYER_STORE_DIR: root }, []).saveRoot, join(root, 'saves'));
  const sandbox = browserSaveRoots({ SPACEFACE_PLAYER_STORE_DIR: '' }, []);
  assert.equal(sandbox.playerStoreDir, null);
  assert.notEqual(sandbox.saveRoot, browserSaveRoots({}, ['--player-saves']).saveRoot);
  const profile = openPlayerProfile(store, 'test');
  await profile.ready;
  for (const name of ['sf.save.quick', 'sf.recovery.quick', 'sf.settings.other', '../settings', 'constructor']) {
    assert.throws(() => profile.setItem(name, '{}'), /Invalid player record/);
  }
  profile.setItem(key, JSON.stringify({ settings: { locale: 'fr-FR' } }));
  assert.ok((await profile.flush()).ok);
  assert.deepEqual(await store.campaignIds(), []);
  assert.deepEqual(await store.swarm().list(), []);
  const next = openPlayerProfile(store, 'test');
  await next.ready;
  assert.equal(JSON.parse(next.getItem(key)).settings.locale, 'fr-FR');
});
