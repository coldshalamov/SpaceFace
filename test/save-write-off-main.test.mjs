import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { collectSimInitStorageKeys } from '../src/runtime/simWorkerChannel.js';
import { fnv1a } from '../src/save/checksum.js';
import { CURRENT_VERSION } from '../src/data/saveVersion.js';
import { OLDEST_SUPPORTED_SAVE_VERSION } from '../src/save/saveVersionWindow.js';
import { campaignHost } from './helpers/campaignStore.mjs';
import { decodeSfs } from '../src/save/store/sfsCodec.js';

const fixture = (name) => readFileSync(new URL(`./fixtures/save-migrations/${name}`, import.meta.url), 'utf8');
const LADDER = new Map(Array.from(
  { length: CURRENT_VERSION - OLDEST_SUPPORTED_SAVE_VERSION + 1 },
  (_, i) => {
    const version = OLDEST_SUPPORTED_SAVE_VERSION + i;
    return [version, `v${version}.json`];
  },
));

test('the campaign worker prepares every supported save fixture and an 8 MB Adventure', async t => {
  const { save, seed } = await campaignHost(t);
  for (const [version, name] of LADDER) {
    const slot = 'rung' + version;
    const envelope = JSON.parse(fixture(name));
    await seed('ladder', slot, envelope);
    const prepared = await save._readCampaign('ladder:' + slot);
    assert.equal(prepared.ok, true, slot + ' ' + prepared.reason);
    assert.equal(prepared.version, version);
  }
  const padded = JSON.parse(fixture(LADDER.get(CURRENT_VERSION)));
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
