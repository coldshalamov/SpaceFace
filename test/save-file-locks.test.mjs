import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { campaignStore } from './helpers/campaignStore.mjs';

const bytes = n => new Uint8Array([n, n + 1]);
const header = generation => ({ kind: 'campaign', campaignId: 'beta', schema: 1, gameVersion: 'test',
  savedAt: '2026-12-30T00:00:00.000Z', generation, playtime: 0, card: { name: 'quick' } });

// Refuse the chosen calls exactly as Windows does while another program holds the file.
function lock(t, name, refuse, code = 'EPERM') {
  const real = fs[name];
  t.mock.method(fs, name, async (...args) => {
    if (refuse(...args.map(String))) throw Object.assign(new Error(code + ': operation not permitted'), { code });
    return real(...args);
  });
}

async function saved(t) {
  const { root, store } = await campaignStore(t);
  const campaign = store.campaign('beta');
  await campaign.write('quick', header(1), bytes(1), null);
  return { campaign, dir: join(root, 'campaigns', 'beta') };
}

test('a file held for a moment during either rename does not fail the save', async t => {
  const { campaign } = await saved(t);
  const held = new Map();
  lock(t, 'rename', (from, to) => {
    if (!/quick\.(sfs|bak)$/.test(to)) return false;
    held.set(to, (held.get(to) ?? 0) + 1);
    return held.get(to) <= 2;
  });
  await campaign.write('quick', header(2), bytes(2), 1);
  assert.deepEqual([...held.values()], [3, 3]);
  assert.deepEqual((await campaign.read('quick')).payload, bytes(2));
  assert.deepEqual((await campaign.readBackup('quick')).payload, bytes(1));
});

test('a file held for a moment during a read still loads', async t => {
  const { campaign } = await saved(t);
  let refused = 0;
  lock(t, 'readFile', file => /quick\.sfs$/.test(file) && refused++ < 2, 'EBUSY');
  const entry = await campaign.read('quick');
  assert.deepEqual(entry.payload, bytes(1));
  assert.equal(entry.recovery, false);
});

test('a file that stays locked reports the failure and keeps the previous save in place', async t => {
  const { campaign, dir } = await saved(t);
  lock(t, 'rename', from => from.endsWith('.tmp'));
  await assert.rejects(campaign.write('quick', header(2), bytes(2), 1), { code: 'EPERM' });
  const entry = await campaign.read('quick');
  assert.deepEqual(entry.payload, bytes(1));
  assert.equal(entry.recovery, false);
  assert.deepEqual(await fs.readdir(dir), ['quick.sfs']);
});
