import assert from 'node:assert/strict';
import test from 'node:test';
import { campaignStore } from './helpers/campaignStore.mjs';
import { openPlayerProfile, readTitleSettings } from '../src/save/store/playerProfile.js';
import { PROFILE_SETTINGS_KEY as key } from '../src/core/graphicsProfileBootstrap.js';
import { loadAchievementBag, mergeAchievementBags, saveAchievementBag } from '../src/systems/achievements.js';

test('a write between title and boot cannot be overwritten by an old page', async t => {
  const { store } = await campaignStore(t);
  const other = openPlayerProfile(store, 'test');
  await other.ready;
  await readTitleSettings(store.profile());
  const newer = JSON.stringify({ settings: { locale: 'es-ES' } });
  other.setItem(key, newer);
  assert.ok((await other.flush()).ok);
  const old = openPlayerProfile(store, 'test');
  await old.ready;
  old.setItem(key, JSON.stringify({ settings: { locale: 'de-DE' } }));
  assert.equal((await old.flush()).ok, false);
  assert.ok((await old.flush()).ok);
  assert.equal(old.getItem(key), newer);
  assert.equal((await readTitleSettings(store.profile())).getItem(key), newer);
});

test('interleaved career saves retain both earned counters', async t => {
  const { store } = await campaignStore(t);
  const first = openPlayerProfile(store, 'test');
  const other = openPlayerProfile(store, 'test', { achievements: mergeAchievementBags });
  await Promise.all([first.ready, other.ready]);
  const bag = loadAchievementBag(first);
  const [a, b] = ['kills', 'docks'];
  bag.counters[a] = 8;
  saveAchievementBag(bag, first);
  assert.ok((await first.flush()).ok);
  const second = loadAchievementBag(other);
  second.counters[b] = 4;
  saveAchievementBag(second, other);
  assert.ok((await other.flush()).ok);
  const fresh = openPlayerProfile(store, 'test');
  await fresh.ready;
  const { counters } = loadAchievementBag(fresh);
  assert.equal(counters[a], 8);
  assert.equal(counters[b], 4);
});
