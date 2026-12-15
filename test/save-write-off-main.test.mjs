import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { collectSimInitStorageKeys } from '../src/runtime/simWorkerChannel.js';
import { fnv1a } from '../src/save/checksum.js';

const fixture = (name) => readFileSync(new URL(`./fixtures/saves/${name}`, import.meta.url), 'utf8');
const LADDER = new Map([
  [1, 'frozen-v01.json'], [2, 'ladder-v02.json'], [3, 'ladder-v03.json'], [4, 'ladder-v04.json'],
  [5, 'ladder-v05.json'], [6, 'ladder-v06.json'], [7, 'ladder-v07.json'], [8, 'ladder-v08.json'],
  [9, 'ladder-v09.json'], [10, 'ladder-v10.json'], [11, 'machine/v11-primary.json'],
  [12, 'frozen-v12.json'], [13, 'ladder-v13.json'], [14, 'machine/v14-primary.json'],
  [15, 'continue-v15-free.json'], [16, 'continue-v16-free.json'], [17, 'continue-v17-free.json'],
  [18, 'continue-v18-free.json'], [19, 'continue-v19-free.json'], [20, 'continue-v20-free.json'],
  [21, 'continue-v21-free.json'], [22, 'continue-v22-free.json'], [23, 'continue-v23-free.json'],
  [24, 'continue-v24-free.json'], [25, 'continue-v25-free.json'], [26, 'continue-v26-free.json'],
  [27, 'continue-v27-free.json'], [28, 'ladder-v28.json'], [29, 'adventure-rig-v29.json'],
  [30, 'ladder-v30.json'],
]);
import { campaignHost } from './helpers/campaignStore.mjs';
import { decodeSfs } from '../src/save/store/sfsCodec.js';

test('the campaign worker prepares every historical fixture and an 8 MB Adventure', async t => {
  const { save, seed } = await campaignHost(t);
  for (const [version, name] of LADDER) {
    const slot = 'rung' + version;
    const envelope = JSON.parse(fixture(name));
    await seed('ladder', slot, envelope);
    const prepared = await save._readCampaign('ladder:' + slot);
    assert.equal(prepared.ok, true, slot + ' ' + prepared.reason);
    assert.equal(prepared.version, version);
  }
  const padded = JSON.parse(fixture(LADDER.get(30)));
  padded.data.pad = 'x'.repeat(8 * 1024 * 1024);
  padded.checksum = fnv1a(JSON.stringify(padded.data));
  await seed('ladder', 'auto', padded);
  const large = await save._readCampaign('ladder:auto');
  assert.equal(large.ok, true, large.reason);
  assert.equal(large.data.pad.length, padded.data.pad.length);
});

test('only encoded campaign bytes reach the page and no Adventure body rides the boot snapshot', async t => {
  const reads = [];
  collectSimInitStorageKeys({ storage: { getItem(key) { reads.push(key); return null; } } });
  assert.ok(!reads.includes('sf.save.quick') && !reads.includes('sf.save.index'));
  const { save, calls, workers } = await campaignHost(t);
  const original = JSON.stringify;
  let serializedHere = false;
  JSON.stringify = (value, ...args) => {
    if (value?.fmt === 'spaceface-save' || (value?.entities?.player && value.world)) serializedHere = true;
    return original(value, ...args);
  };
  try { assert.equal(await save.saveAsync('quick'), true); }
  finally { JSON.stringify = original; }
  assert.equal(serializedHere, false);
  assert.equal(workers.length, 1);
  const writes = calls.filter(call => call.op === 'write');
  assert.equal(writes.length, 1);
  const [write] = writes;
  assert.equal(write.kind, 'campaign');
  assert.equal(write.expectedGeneration, null);
  assert.ok(!('data' in write || 'descriptor' in write));
  const file = await decodeSfs(write.bytes);
  const envelope = JSON.parse(new TextDecoder().decode(file.payload));
  assert.equal(envelope.slot, 'quick');
  assert.equal(envelope.checksum, fnv1a(JSON.stringify(envelope.data)));
  calls.length = 0;
  assert.ok((await save.listSlots())[write.campaignId + ':quick']);
  assert.deepEqual(calls.map(call => call.op), ['campaignIds', 'list']);
});
