import test from 'node:test';
import assert from 'node:assert/strict';
import { campaignFlight } from './helpers/campaignStore.mjs';
import { AUTO_SLOTS } from '../src/save/saveSlots.js';
import { CURRENT_VERSION } from '../src/data/saveVersion.js';
import { slotRowSubLine } from '../src/ui/screens/saveLoad.js';
import { saveErrorText } from '../src/ui/saveFeedback.js';

async function futureCampaign(t, slots) {
  const h = await campaignFlight(t);
  assert.ok(await h.save.saveAsync('auto'));
  const [id] = await h.store.campaignIds();
  const future = { fmt: 'spaceface-save', version: CURRENT_VERSION + 1,
    savedAt: '2030-01-01T00:00:00Z', data: { future: true } };
  const handle = h.store.campaign(id);
  const read = () => Promise.all(slots.map(slot => handle.raw(slot)));
  for (const slot of slots) await h.seed(id, slot, { ...future, slot }, 2);
  const errors = [];
  h.bus.on('save:error', error => errors.push(error));
  return { ...h, id, handle, read, before: await read(), errors };
}

test('a newer autosave is visible and Continue and named load leave both generations intact', async t => {
  const { save, id, handle, read, before, errors } = await futureCampaign(t, ['auto']);
  const older = await handle.readBackup('auto');
  assert.ok(older);
  const card = (await save.listSlots())[id + ':auto'];
  assert.equal(card.reason, 'newer_version');
  assert.equal(slotRowSubLine(card), 'This save is from a newer version of SpaceFace');
  assert.equal(await save.load('latest'), false);
  assert.equal(await save.loadAsync('latest'), false);
  assert.equal(await save.loadAsync('auto'), false);
  assert.deepEqual(errors.map(e => e.reason), Array(3).fill('newer_version'));
  assert.equal(saveErrorText(errors[0]), 'This save is from a newer version of SpaceFace');
  assert.deepEqual(await read(), before);
  assert.deepEqual(await handle.readBackup('auto'), older);
});

test('manual saves and a full newer autosave ring refuse writes and report once per slot', async t => {
  const { save, read, before, errors } = await futureCampaign(t, [...AUTO_SLOTS, 'pilot']);
  for (const slot of ['auto', 'pilot', 'auto']) assert.equal(await save.saveAsync(slot), false);
  assert.deepEqual(await read(), before);
  assert.deepEqual(errors.map(({ slot, reason }) => [slot, reason]), [['auto', 'newer_version'], ['pilot', 'newer_version']]);
  assert.equal(saveErrorText(errors[0]), 'This save is from a newer version of SpaceFace');
});

test('a queued autosave settles on a newer ring without retrying or writing', async t => {
  const { save, read, before, errors } = await futureCampaign(t, AUTO_SLOTS);
  const tasks = [];
  save._scheduleAutosaveWork = task => tasks.push(task);
  assert.ok(save.requestAutosave('opening', { force: true }));
  for (let i = 0; tasks.length && i < 400; i++) await tasks.shift()();
  assert.equal(tasks.length, 0);
  assert.ok(!save._autosaveInFlight);
  assert.deepEqual(errors.map(e => e.reason), ['newer_version']);
  assert.deepEqual(await read(), before);
});
