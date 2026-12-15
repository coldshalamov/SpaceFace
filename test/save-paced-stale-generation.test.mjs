// Exercise the actual write boundary after the worker selects a generation
// and before the file host compares it with the incumbent.
import assert from 'node:assert/strict';
import test from 'node:test';
import { campaignFlight } from './helpers/campaignStore.mjs';
import { createSaveFileStore } from '../src/save/store/saveFileStore.js';

async function competingWriter(t, { auto = false, remove = false, fail = false } = {}) {
  const h = await campaignFlight(t);
  const { save, state, store, request, events } = h;
  const slot = auto ? 'auto' : 'quick';
  state.player.credits = 4242;
  assert.ok(await save.saveAsync(slot));
  if (auto) {
    assert.ok(await save.saveAsync(slot));
    assert.ok(await save.saveAsync(slot));
  }
  const [id] = await store.campaignIds();
  const handle = store.campaign(id);
  let rival = null, attempts = 0;
  save.helpers.saveFileStore = createSaveFileStore(async op => {
    if (op.op === 'write') {
      attempts++;
      const previous = await handle.read(op.slot);
      assert.equal(op.expectedGeneration, previous.header.generation);
      if (remove) await handle.delete(op.slot);
      else {
        state.player.credits = 9001;
        const env = save.serialize(op.slot);
        await h.seed(id, op.slot, env, previous.header.generation + 1);
        rival = await handle.raw(op.slot);
      }
      if (fail) throw new Error('quota exceeded');
    }
    return request(op);
  });
  events.length = 0;
  state.player.credits = 17;
  if (auto) {
    const tasks = [];
    save._scheduleAutosaveWork = fn => tasks.push(fn);
    assert.ok(save.requestAutosave('dock', { force: true }));
    while (tasks.length) await tasks.shift()();
  } else assert.equal(await save.saveAsync(slot), false);
  assert.equal(attempts, 1);
  assert.equal(events.filter(e => e.name === 'save:completed').length, 0);
  assert.equal(events.filter(e => e.name === 'save:error').length, 1);
  if (remove) {
    assert.equal(await handle.read(slot), null);
    assert.equal(await handle.readBackup(slot), null);
    return;
  }
  assert.ok(rival);
  assert.deepEqual(await handle.raw(slot), rival);
  assert.equal(JSON.parse(await save.exportSlotAsync(slot)).data.player.credits, 9001);
  assert.equal((await save.slotCardData(slot, true)).player.credits, 4242);
}

test('a paced save cannot overwrite a newer Quick generation', t => competingWriter(t));
test('a paced save cannot resurrect a deleted Quick', t => competingWriter(t, { remove: true }));
test('autosave keeps the newer generation and its backup', t => competingWriter(t, { auto: true }));
test('a failed autosave never rolls back over a competing write', t => competingWriter(t, { auto: true, fail: true }));

test('an exit save supersedes an autosave already capturing an earlier tick', async t => {
  const { save, state, events } = await campaignFlight(t);
  const tasks = [];
  save._scheduleAutosaveWork = fn => tasks.push(fn);
  assert.ok(save.requestAutosave('dock', { force: true }));
  await tasks.shift()();
  state.player.credits = 999;
  assert.ok(await save.requestExitAutosave({ paced: true }));
  while (tasks.length) await tasks.shift()();
  assert.equal(JSON.parse(await save.exportSlotAsync('auto')).data.player.credits, 999);
  assert.equal(events.filter(e => e.name === 'save:completed').length, 1);
});
