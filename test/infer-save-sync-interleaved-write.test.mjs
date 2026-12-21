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

// A profile handle whose writes are released by the test. The gate promise is
// handed straight back to the commit loop, so resolving it schedules the
// loop's next step exactly as the real store would. The real write runs
// behind the gate only so the read-back below is durable.
function gatedProfile(store) {
  const real = store.profile();
  const calls = [];
  const waiters = [];
  const handle = {
    read: slot => real.read(slot),
    delete: (slot, generation) => real.delete(slot, generation),
    write(slot, header, payload, previous) {
      let release;
      const gate = new Promise(resolve => { release = resolve; });
      const persisted = gate.then(() => real.write(slot, header, payload, previous));
      persisted.catch(() => {});
      calls.push({ slot, header, previous, release, persisted });
      for (const wake of waiters.splice(0)) wake();
      return gate;
    },
  };
  async function callAt(index) {
    while (calls.length <= index) await new Promise(resolve => waiters.push(resolve));
    return calls[index];
  }
  return { host: { profile: () => handle, swarm: () => store.swarm() }, calls, callAt };
}

const drainMicrotasks = () => new Promise(resolve => setImmediate(resolve));

async function finishGatedProfile(store, profile, gated, second) {
  await gated.calls[0].persisted;
  gated.calls[1].release();
  await gated.calls[1].persisted;
  assert.equal(gated.calls[0].header.generation, 1);
  assert.equal(gated.calls[1].previous, 1);
  assert.equal(gated.calls[1].header.generation, 2);
  assert.ok((await profile.flush()).ok);
  const fresh = openPlayerProfile(store, 'test');
  await fresh.ready;
  assert.equal(fresh.getItem(key), second);
  const entry = await store.profile().read('settings');
  assert.equal(entry.header.generation, 2);
}

test('an edit queued while the first write is outstanding dispatches without a flush', async t => {
  const { store } = await campaignStore(t);
  const gated = gatedProfile(store);
  const profile = openPlayerProfile(gated.host, 'test');
  await profile.ready;
  const first = JSON.stringify({ settings: { locale: 'fr-FR' } });
  const second = JSON.stringify({ settings: { locale: 'de-DE' } });
  profile.setItem(key, first);
  await gated.callAt(0);
  profile.setItem(key, second);
  gated.calls[0].release();
  await drainMicrotasks();
  assert.equal(gated.calls.length, 2);
  await finishGatedProfile(store, profile, gated, second);
});

test('an edit queued in the settlement gap after the first write starts its own commit', async t => {
  const { store } = await campaignStore(t);
  const gated = gatedProfile(store);
  const profile = openPlayerProfile(gated.host, 'test');
  await profile.ready;
  const first = JSON.stringify({ settings: { locale: 'fr-FR' } });
  const second = JSON.stringify({ settings: { locale: 'de-DE' } });
  profile.setItem(key, first);
  await gated.callAt(0);
  // No await between resolving the write and queueing the edit: the edit
  // lands after the dirty loop exits but before the commit promise settles.
  // It must dispatch on its own, with no flush or third edit to wake it.
  gated.calls[0].release();
  queueMicrotask(() => profile.setItem(key, second));
  await drainMicrotasks();
  assert.equal(gated.calls.length, 2);
  await finishGatedProfile(store, profile, gated, second);
});
