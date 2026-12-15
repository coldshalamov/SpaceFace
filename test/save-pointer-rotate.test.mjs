import test from 'node:test';
import assert from 'node:assert/strict';
import { campaignHost, campaignStore } from './helpers/campaignStore.mjs';
import { createSaveFileStore } from '../src/save/store/saveFileStore.js';

test('a late writer cannot replace the new campaign generation or its recovery copy', async t => {
  const { store, request } = await campaignStore(t);
  const one = store.campaign('east');
  const two = createSaveFileStore(request).campaign('east');
  const header = generation => ({ kind: 'campaign', campaignId: 'east', generation,
    schema: 32, gameVersion: 'fixture', savedAt: generation, playtime: 0, card: {} });
  const bytes = n => new Uint8Array([n]);
  await one.write('quick', header(1), bytes(1), null);
  const [seen] = await two.list();
  await one.write('quick', header(2), bytes(2), 1);
  await assert.rejects(two.write('quick', header(2), bytes(3), seen.header.generation), /generation changed/);
  assert.deepEqual((await two.read('quick')).payload, bytes(2));
  assert.deepEqual((await two.readBackup('quick')).payload, bytes(1));
  await one.delete('quick');
  await assert.rejects(two.write('quick', header(3), bytes(4), 2), /generation changed/);
  assert.equal(await two.read('quick'), null);
});

test('worker rotation compares the targeted generation and refuses a newer campaign schema', async t => {
  const { save, store, calls } = await campaignHost(t);
  assert.ok(await save.saveAsync('quick'));
  assert.ok(await save.saveAsync('quick'));
  assert.deepEqual(calls.filter(r => r.op === 'write').map(r => r.expectedGeneration), [null, 1]);
  const [id] = await store.campaignIds();
  const handle = store.campaign(id);
  const { header, payload } = await handle.read('quick');
  await handle.write('quick', { ...header, generation: 3, schema: header.schema + 1 }, payload, 2);
  assert.equal(await save.saveAsync('quick'), false);
  assert.equal((await handle.read('quick')).header.generation, 3);
  assert.equal((await handle.readBackup('quick')).header.generation, 2);
  assert.equal((await save.listSlots())[id + ':quick'].reason, 'newer_version');
});
