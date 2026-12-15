import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { campaignFlight } from './helpers/campaignStore.mjs';
import { openPlayerProfile } from '../src/save/store/playerProfile.js';
import { ACHIEVEMENTS_STORAGE_KEY } from '../src/systems/achievements.js';
import { selectLatestOccupiedSlot, isSaveSlotId as isSaveSlotIdFromOwner } from '../src/save/saveSystem.js';
import { isSaveSlotId as isSaveSlotIdReadModel, selectLatestOccupiedSlot as selectLatestOccupiedSlotReadModel } from '../src/save/saveSlotIdentity.js';

const WHEN = '2026-10-15T10:00:00.000Z';

test('Continue only sees campaign headers and leaves earned profile data intact', async t => {
  const { store, save, state } = await campaignFlight(t);
  const profile = openPlayerProfile(store, 'test');
  await profile.ready;
  const medals = JSON.stringify({ schemaVersion: 1, unlocked: {}, counters: { kills: 13 } });
  profile.setItem(ACHIEVEMENTS_STORAGE_KEY, medals);
  assert.ok((await profile.flush()).ok);
  assert.equal(selectLatestOccupiedSlot(await save.listSlots()), null);
  state.player.credits = 612;
  assert.ok(await save.saveAsync('my-expedition'));
  const [id] = await store.campaignIds();
  const cards = await save.listSlots();
  assert.deepEqual(Object.keys(cards), [id + ':my-expedition']);
  assert.equal(selectLatestOccupiedSlot(cards), id + ':my-expedition');
  state.player.credits = 0;
  assert.ok(await save.load('latest'));
  assert.equal(state.player.credits, 612);
  assert.equal(profile.getItem(ACHIEVEMENTS_STORAGE_KEY), medals);
});

test('Continue skips a damaged newer file and leaves it available to export', async t => {
  const { store, save, state, root } = await campaignFlight(t);
  assert.ok(await save.saveAsync('custom-route'));
  state.player.credits = 100;
  assert.ok(await save.saveAsync('quick'));
  const [id] = await store.campaignIds();
  await writeFile(join(root, 'campaigns', id, 'quick.sfs'), 'broken');
  const cards = await save.listSlots();
  assert.equal(cards[id + ':quick'].reason, 'damaged');
  assert.equal(selectLatestOccupiedSlot(cards), id + ':custom-route');
  assert.ok(await save.load('latest'));
  assert.equal(state.player.credits, 2000);
  assert.equal(new TextDecoder().decode(await save.exportBrokenSlot(id + ':quick')), 'broken');
});

test('pure slot identity matches the registered save API for valid, reserved and unsafe keys', () => {
  for (const slot of ['', 'index', '__proto__', 'constructor', 'prototype', 'achievements',
    'crucible_meta', 'quick', 'custom-route']) {
    assert.equal(isSaveSlotIdReadModel(slot), isSaveSlotIdFromOwner(slot), slot);
  }
  const polluted = {
    achievements: { savedAt: '2099-01-01', playtimeS: 99999 },
    crucible_meta: { savedAt: '2099-01-01', playtimeS: 99999 },
    'custom-route': { savedAt: WHEN, playtimeS: 60 },
  };
  assert.equal(selectLatestOccupiedSlotReadModel(polluted, isSaveSlotIdReadModel), 'custom-route');
  assert.equal(selectLatestOccupiedSlotReadModel(polluted, isSaveSlotIdFromOwner), 'custom-route');
});
