import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, writeFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { campaignHost } from './helpers/campaignStore.mjs';
import { latestContinueSave } from '../src/ui/screens/mainMenu.js';
import { loadRowIds, stageActions } from '../src/ui/screens/saveLoad.js';
import { decodeSfs } from '../src/save/store/sfsCodec.js';

test('a new Adventure starts its own rotation and Continue restores the newest flight', async t => {
  const { h, save, store, root, workers } = await campaignHost(t);
  await h.send(1);
  assert.equal(await save.saveAsync('quick'), true);
  assert.equal(await save.saveAsync('1', { label: 'First berth' }), true);
  const [first] = await store.campaignIds();
  const before = await store.campaign(first).raw('1');
  const quick = await store.campaign(first).raw('quick');
  for (let i = 0; i < 4; i++) {
    await h.send(1);
    assert.equal(await save.saveAsync('auto'), true);
  }
  const folder = join(root, 'campaigns', first);
  assert.deepEqual((await readdir(folder)).sort(),
    ['1.sfs', 'auto-2.sfs', 'auto-3.sfs', 'auto.bak', 'auto.sfs', 'quick.sfs']);
  assert.deepEqual(await store.campaign(first).raw('1'), before);
  assert.deepEqual(await store.campaign(first).raw('quick'), quick);
  const oldAuto = await readFile(join(folder, 'auto.sfs'));
  const launch = await h.send(0, { kind: 'mode', mode: 'loading' },
    { kind: 'rpc', op: 'newGameBoot', id: 'new', args: { opts: { seed: 512 } } });
  assert.equal(launch.rpcAcks.find(ack => ack.id === 'new').result.ok, true);
  await h.send(1, { kind: 'mode', mode: 'flight' });
  assert.equal(await save.saveAsync('auto'), true);
  assert.equal(workers.length, 1);
  assert.equal((await store.campaignIds()).length, 2);
  assert.deepEqual(await readFile(join(folder, 'auto.sfs')), oldAuto);
  const reply = await h.send(0, { kind: 'rpc', op: 'saveList', id: 'headers' });
  const cards = reply.rpcAcks.find(ack => ack.id === 'headers').result.value;
  const latest = latestContinueSave(cards);
  assert.notEqual(latest.meta.campaignId, first);
  assert.equal(cards[first + ':1'].label, 'First berth');
  assert.ok(loadRowIds(cards).includes(first + ':auto-2'));
  assert.ok(!stageActions(cards[first + ':1'], true, true, first + ':1').some(a => a.action === 'save'));
  assert.equal(await save.saveAsync(first + ':1'), false);
  assert.equal(await save.loadAsync('latest'), true);
  assert.equal(h.state.meta.seed, 512);
  assert.equal(await save.loadAsync(first + ':1'), true);
  assert.equal(h.state.meta.seed, 47);
  let committed;
  h.bus.on('save:restoreCommitted', receipt => { committed = receipt; });
  assert.equal(await save.loadAsync('quick'), true);
  assert.equal(committed.slot, 'quick', 'F9 admission receives the same slot it requested');
  assert.equal(committed.campaignId, first);
  assert.equal(committed.fileSlot, 'quick');
  assert.equal(h.state.save.currentSlot, 'quick');
  assert.equal(h.state.meta.seed, 47);
});

test('fresh headers see damaged files, backup-only slots and deletion of both generations', async t => {
  const { save, root, store } = await campaignHost(t);
  assert.ok(await save.saveAsync('1', { label: 'First' }));
  assert.ok(await save.saveAsync('1', { label: 'Second' }));
  const [id] = await store.campaignIds();
  const slot = id + ':1';
  const folder = join(root, 'campaigns', id);
  const cards = await save.listSlots();
  assert.equal(cards[slot].label, 'Second');
  assert.equal(cards[slot].recoveryAvailable, true);
  const exported = JSON.parse(await save.exportSlotAsync(slot));
  assert.equal(exported.label, 'Second');
  const broken = new Uint8Array([7, 0, 8]);
  await writeFile(join(folder, '1.sfs'), broken);
  assert.deepEqual(await save.exportBrokenSlot(slot), broken);
  const recovered = (await save.listSlots())[slot];
  assert.equal(recovered.label, 'First');
  assert.equal(recovered.integrity, 'recovery');
  assert.ok(await save.loadAsync(slot));
  assert.equal((await decodeSfs(await readFile(join(folder, '1.bak')))).header.card.label, 'First');
  assert.ok(await save.deleteSlot(slot));
  assert.deepEqual(await readdir(folder), []);
  assert.deepEqual(await save.listSlots(), {});
  assert.ok(await save.importString(JSON.stringify(exported), '1'));
  assert.equal(Object.keys(await save.listSlots()).length, 1);
});

test('a damaged autosave stays exportable while quit rotates through the remaining files', async t => {
  const { save, root, store } = await campaignHost(t);
  for (let i = 0; i < 3; i++) assert.ok(await save.saveAsync('auto'));
  const [id] = await store.campaignIds();
  const path = join(root, 'campaigns', id, 'auto.sfs');
  await writeFile(path, 'damaged');
  assert.ok(await save.saveAsync('auto', { reason: 'exit' }));
  assert.equal(await readFile(path, 'utf8'), 'damaged');
  assert.equal((await store.campaign(id).read('auto-2')).header.generation, 2);
});
