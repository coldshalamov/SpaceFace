import assert from 'node:assert/strict';
import test from 'node:test';
import { gzipSync } from 'node:zlib';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { campaignFlight } from './helpers/campaignStore.mjs';
import { createSaveFileStore } from '../src/save/store/saveFileStore.js';
import { SAVE_IMPORT_MAX_BYTES, restorePrepareSaveJsonAsync } from '../src/save/saveWorker.js';
import { CURRENT_VERSION } from '../src/data/saveVersion.js';

test('exit beside several large saves keeps the exact primary bytes and honors the file quota', async t => {
  const { save, state, request } = await campaignFlight(t);
  const saved = new Map();
  state.player.moduleInventory = Array.from({ length: 1500 }, (_, i) => ({
    instanceId: 'item-' + i, defId: 'module_shield_booster_s',
  }));
  for (const slot of ['quick', '1', '2']) {
    assert.ok(await save.saveAsync(slot));
    saved.set(slot, await save.exportBrokenSlot(slot));
  }
  let budget = 1024 * 1024;
  save.helpers.saveFileStore = createSaveFileStore(op => {
    if (op.op === 'write' && (budget -= op.bytes.length) < 0) throw new Error('quota');
    return request(op);
  });
  assert.ok(await save.requestExitAutosave({ paced: true }));
  assert.equal(JSON.parse(await save.exportSlotAsync('auto')).data.player.moduleInventory.length, 1500);
  budget = 0;
  assert.equal(await save.requestExitAutosave({ paced: true }), false);
  for (const [slot, raw] of saved) assert.deepEqual(await save.exportBrokenSlot(slot), raw);
});

test('Quick keeps the previous generation through truncation, quota rejection and a torn primary', async t => {
  const { save, state, store, request, root } = await campaignFlight(t);
  state.player.credits = 5000;
  assert.ok(await save.saveAsync('quick'));
  const [id] = await store.campaignIds();
  const file = store.campaign(id);
  const first = await file.read('quick');
  state.player.credits = 7000;
  assert.ok(await save.saveAsync('quick'));
  assert.deepEqual((await file.readBackup('quick')).payload, first.payload);
  const current = await file.raw('quick');
  save.helpers.saveFileStore = createSaveFileStore(op => request(op.op === 'write'
    ? { ...op, bytes: op.bytes.slice(0, -8) } : op));
  assert.equal(await save.saveAsync('quick'), false);
  assert.deepEqual(await file.raw('quick'), current);
  await writeFile(join(root, 'campaigns', id, 'quick.sfs'), 'torn');
  save.helpers.saveFileStore = createSaveFileStore(op => {
    if (op.op === 'write') throw new Error('quota');
    return request(op);
  });
  assert.equal(await save.saveAsync('quick'), false);
  assert.deepEqual((await file.readBackup('quick')).payload, first.payload);
  save.helpers.saveFileStore = store;
  state.player.credits = 9000;
  assert.ok(await save.saveAsync('quick'));
  assert.deepEqual((await file.readBackup('quick')).payload, first.payload);
  assert.ok(await save.restoreBackup('quick'));
  assert.equal(state.player.credits, 5000);
});

test('gzip imports reject bad CRC, extra streams, deep data and expansion past the actual limit', async t => {
  const { save } = await campaignFlight(t);
  const prepare = bytes => restorePrepareSaveJsonAsync(JSON.stringify({
    fmt: 'spaceface-save-gz', gz: 1, version: CURRENT_VERSION, payload: bytes.toString('base64'),
  }), CURRENT_VERSION);
  const valid = gzipSync(JSON.stringify(save.serialize('quick')));
  assert.ok((await prepare(valid)).ok);
  const corrupt = Buffer.from(valid);
  corrupt[corrupt.length - 8] ^= 1;
  const tailed = Buffer.concat([valid.subarray(0, -8), Buffer.alloc(4), valid.subarray(-8)]);
  for (const bytes of [corrupt, tailed, Buffer.concat([valid, valid])]) {
    assert.equal((await prepare(bytes)).ok, false);
  }
  const oversized = gzipSync(JSON.stringify({ data: { padding: 'x'.repeat(SAVE_IMPORT_MAX_BYTES) } }));
  oversized.writeUInt32LE(1, oversized.length - 4);
  assert.equal((await prepare(oversized)).ok, false);
  const deep = save.serialize('quick');
  delete deep.checksum;
  let cursor = deep.data;
  for (let i = 0; i < 70; i++) cursor = cursor.branch = {};
  assert.equal((await prepare(gzipSync(JSON.stringify(deep)))).reason, 'import_depth_limit');
});
