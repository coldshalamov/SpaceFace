import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import { encodeSfs, decodeSfs, readSfsHeader } from '../src/save/store/sfsCodec.js';

const header = { kind: 'campaign', campaignId: 'home-42', schema: 32, gameVersion: '0.2.0',
  savedAt: '2026-12-14T23:00:00Z', generation: 4, playtime: 123.5, card: { title: 'Hélios ⚙' } };

test('SFS1 lengths frame UTF-8 metadata, a binary gzip stream and a digest of both plus prefix', async () => {
  const payload = Uint8Array.from({ length: 16384 }, (_, i) => i & 255);
  const file = await encodeSfs(header, payload);
  const view = Buffer.from(file);
  assert.equal(view.toString('ascii', 0, 4), 'SFS1');
  const offset = 16 + view.readUInt32BE(4);
  assert.equal(offset + view.readUInt32BE(8) + 32, view.length);
  assert.equal(view.readUInt32BE(12), payload.length);
  assert.deepEqual(gunzipSync(view.subarray(offset, -32)), Buffer.from(payload));
  assert.deepEqual(createHash('sha256').update(view.subarray(0, -32)).digest(), view.subarray(-32));
  assert.deepEqual(await readSfsHeader(file), header);
  assert.deepEqual(await decodeSfs(Buffer.concat([Buffer.alloc(3), view]).subarray(3)), { header, payload });
});

test('no flipped byte in prefix, card, compressed data or checksum is trusted', async () => {
  const file = await encodeSfs(header, new Uint8Array([0, 255, 3]));
  for (const i of [0, 7, 15, 30, file.length - 40, file.length - 1]) {
    const bad = file.slice();
    bad[i] ^= 1;
    await assert.rejects(decodeSfs(bad));
    await assert.rejects(readSfsHeader(bad));
  }
  await assert.rejects(decodeSfs(file.slice(0, -1)));
  await assert.rejects(encodeSfs({ ...header, generation: -1 }, new Uint8Array()));
  await assert.rejects(encodeSfs({ ...header, campaignId: '../profile' }, new Uint8Array()));
});
