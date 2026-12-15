// M6 corrupted-save recovery: transactional previous generation + Continue failover.
// Run: node --test test/m6-corrupt-save-recovery.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { campaignFlight } from './helpers/campaignStore.mjs';
import { createSaveFileStore } from '../src/save/store/saveFileStore.js';
import { slotRowSubLine } from '../src/ui/screens/saveLoad.js';

async function generations(t) {
  const h = await campaignFlight(t);
  for (const credits of [365, 425]) {
    h.state.player.credits = credits;
    assert.ok(await h.save.saveAsync('quick'));
  }
  const [id] = await h.store.campaignIds();
  const path = join(h.root, 'campaigns', id);
  return { ...h, key: id + ':quick', primary: join(path, 'quick.sfs'), backup: join(path, 'quick.bak') };
}

test('autosaves coalesce, report a failed write once and retry without losing the previous generation', async t => {
  const { save, events, store, request } = await campaignFlight(t);
  const tasks = [];
  save._scheduleAutosaveWork = fn => tasks.push(fn);
  const drain = async () => { while (tasks.length) await tasks.shift()(); };
  const trigger = () => save.requestAutosave('undock', { force: true });
  assert.ok(trigger());
  trigger();
  assert.equal(events.length, 0);
  await drain();
  assert.equal(events.filter(e => e.name === 'save:completed').length, 1);
  const first = await save.exportBrokenSlot('auto');
  save.helpers.saveFileStore = createSaveFileStore(op => {
    if (op.op === 'write') throw new Error('quota');
    return request(op);
  });
  assert.ok(trigger());
  await drain();
  assert.equal(events.filter(e => e.name === 'save:error').length, 1);
  assert.deepEqual(await save.exportBrokenSlot('auto'), first);
  save.helpers.saveFileStore = store;
  assert.ok(trigger());
  await drain();
  assert.ok(await save.exportSlotAsync('auto-2'));
});

for (const missing of [true, false]) {
  test((missing ? 'missing' : 'corrupt') + ' primary leaves the backup discoverable, playable, exportable and deletable', async t => {
    const { save, state, key, primary, events } = await generations(t);
    assert.equal(events.filter(e => e.name === 'save:backup').length, 1);
    if (missing) await unlink(primary);
    else await writeFile(primary, 'broken');
    const card = (await save.listSlots())[key];
    assert.equal(card.integrity, 'recovery');
    assert.match(slotRowSubLine(card), /^Earlier save/);
    assert.equal(JSON.parse(await save.exportSlotAsync(key)).data.player.credits, 365);
    assert.ok(await save.load(missing ? 'latest' : key));
    assert.equal(state.player.credits, 365);
    assert.equal(events.filter(e => e.name === 'save:error').length, 0);
    assert.equal(events.find(e => e.name === 'save:recovered').payload.promoted, false);
    assert.ok(await save.deleteSlot(key));
    assert.deepEqual(await save.listSlots(), {});
  });
}

test('a corrupt primary never rotates over a healthy backup', async t => {
  const { save, state, primary } = await generations(t);
  await writeFile(primary, 'broken');
  state.player.credits = 123;
  assert.ok(await save.saveAsync('quick'));
  assert.ok(await save.restoreBackup('quick'));
  assert.equal(state.player.credits, 365);
});

test('a double failure leaves flight intact and Continue skips the unreadable pair', async t => {
  const { save, state, primary, backup, key } = await generations(t);
  await writeFile(primary, 'broken');
  await writeFile(backup, 'broken');
  state.player.credits = 900;
  assert.equal(await save.load(key), false);
  assert.equal(state.player.credits, 900);
  assert.equal(await save.saveAsync('quick'), false);
  assert.ok(await save.saveAsync('1'));
  state.player.credits = 1;
  assert.ok(await save.load('latest'));
  assert.equal(state.player.credits, 900);
});

test('Continue reaches the oldest autosave when both newer files are torn', async t => {
  const { save, state, root, store } = await campaignFlight(t);
  for (const credits of [365, 425, 500]) {
    state.player.credits = credits;
    state.meta.playtimeS += 1;
    assert.ok(await save.saveAsync('auto'));
  }
  const [id] = await store.campaignIds();
  const folder = join(root, 'campaigns', id);
  for (const name of ['auto-2', 'auto-3']) await writeFile(join(folder, name + '.sfs'), 'torn');
  assert.ok(await save.load('latest'));
  assert.equal(state.player.credits, 365);
  assert.equal((await store.campaign(id).list()).length, 3);
});
