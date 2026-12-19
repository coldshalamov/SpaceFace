// S02 (LIFE-11): stale writer leases and pending temp files on the save
// host's promotion failure paths. Every case drives the real owners
// (createSaveFileHost -> acquireStoreWriter) with failures injected at the
// host's existing afterStep seam, plus a simulated dead-writer reclaim
// (another shell removing the dead lease and publishing a successor),
// exactly the interleaving storeWriter's PID reclaim exists for.
import assert from 'node:assert/strict';
import test from 'node:test';
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { readFile, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { campaignStore } from './helpers/campaignStore.mjs';
import { PROFILE_SETTINGS_KEY as key } from '../src/core/graphicsProfileBootstrap.js';
import { wallNowIso } from '../src/core/wallNow.js';
import { createSaveFileHost } from '../scripts/lib/saveFileHost.cjs';
import { acquireStoreWriter } from '../scripts/lib/storeWriter.cjs';
import { createSaveFileStore, PAGE_PROFILE_SLOT as slot } from '../src/save/store/saveFileStore.js';
import { decodeSfs } from '../src/save/store/sfsCodec.js';

const lockOf = root => join(root, '.writer-lock');
const profileFile = (root, suffix) => join(root, 'profile', slot + suffix);
const settingsOf = generation => JSON.stringify({ schema: 1, values: { [key]: `{"settings":{"uiScale":${generation}}}` }, importedOrigins: [] });
const headerOf = generation => ({
  kind: 'profile', campaignId: null, schema: 1, gameVersion: 'test',
  savedAt: wallNowIso(), generation, playtime: 0, card: { name: slot },
});
const writeAt = (request, generation, expectedGeneration) =>
  createSaveFileStore(request).profile().write(slot, headerOf(generation), new TextEncoder().encode(settingsOf(generation)), expectedGeneration);
async function readDecoded(root, suffix) {
  const decoded = await decodeSfs(await readFile(profileFile(root, suffix)));
  return { generation: decoded.header.generation, settings: JSON.parse(new TextDecoder().decode(decoded.payload)).values[key] };
}
async function assertNoTemp(root) {
  assert.ok(!(await readdir(join(root, 'profile'))).some(name => name.endsWith('.tmp')), 'no pending temp file remains');
}
async function seedGenerationOne(t) {
  const { root } = await campaignStore(t);
  await writeAt(createSaveFileHost(root).request, 1, undefined);
  return root;
}

test('releasing a dead writer leaves a successor lease intact and is idempotent', t => {
  const root = mkdtempSync(join(tmpdir(), 'spaceface-s02-lease-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const deadRelease = acquireStoreWriter(root);
  // Another shell reclaims the dead lease: lock removed, successor published.
  rmSync(lockOf(root), { recursive: true, force: true });
  const liveRelease = acquireStoreWriter(root);
  const liveMarker = readdirSync(lockOf(root));
  assert.equal(liveMarker.length, 1);

  assert.doesNotThrow(() => deadRelease());
  assert.deepEqual(readdirSync(lockOf(root)), liveMarker, 'dead release must not steal the successor lock');
  assert.throws(() => acquireStoreWriter(root), error => error.code === 'STORE_BUSY');

  liveRelease();
  assert.equal(existsSync(lockOf(root)), false);
  assert.doesNotThrow(() => liveRelease(), 'release is idempotent');
  assert.doesNotThrow(() => deadRelease(), 'release is idempotent');
});

test('releasing a writer whose lease is already gone does not throw', t => {
  const root = mkdtempSync(join(tmpdir(), 'spaceface-s02-gone-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const release = acquireStoreWriter(root);
  rmSync(lockOf(root), { recursive: true, force: true });
  assert.doesNotThrow(() => release());
});

test('a reclaimed writer release touches only its own marker name', t => {
  const root = mkdtempSync(join(tmpdir(), 'spaceface-s02-name-bound-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const staleRelease = acquireStoreWriter(root);
  const staleMarker = readdirSync(lockOf(root))[0];
  // Another shell reclaims the dead lease and publishes its successor.
  rmSync(lockOf(root), { recursive: true, force: true });
  const successorRelease = acquireStoreWriter(root);
  const successorMarker = readdirSync(lockOf(root));
  assert.equal(successorMarker.length, 1);
  assert.notEqual(successorMarker[0], staleMarker, 'successor marker name differs from the stale owner');

  assert.doesNotThrow(() => staleRelease());
  assert.deepEqual(readdirSync(lockOf(root)), successorMarker, 'successor lock intact byte-for-byte');
  assert.deepEqual(readdirSync(join(lockOf(root), successorMarker[0])), [], 'successor marker intact and empty');
  assert.throws(() => acquireStoreWriter(root), error => error.code === 'STORE_BUSY');

  assert.doesNotThrow(() => staleRelease(), 'release is idempotent');
  assert.deepEqual(readdirSync(lockOf(root)), successorMarker, 'repeat stale release still leaves the successor intact');

  successorRelease();
  assert.equal(existsSync(lockOf(root)), false, 'successor release vacates the lock');

  const thirdRelease = acquireStoreWriter(root);
  assert.equal(readdirSync(lockOf(root)).length, 1, 'third writer acquires only after successor release');
  thirdRelease();
  assert.equal(existsSync(lockOf(root)), false);
});

test('a promotion failure before replace keeps the prior generation and the successor lease', async t => {
  const root = await seedGenerationOne(t);
  let successorRelease;
  const broken = createSaveFileHost(root, {
    afterStep(at) {
      if (at !== 'backup') return;
      // Mid-commit the writer is reclaimed as dead and a successor takes
      // the lease; then this promotion step fails.
      rmSync(lockOf(root), { recursive: true, force: true });
      successorRelease = acquireStoreWriter(root);
      throw new Error('disk full');
    },
  });
  await assert.rejects(writeAt(broken.request, 2, 1), error => error.message === 'disk full');

  // The dead writer's finally-release ran above: the successor lease and
  // the verified prior generation (now the backup) must both survive.
  assert.equal(readdirSync(lockOf(root)).length, 1, 'successor lease intact');
  assert.throws(() => acquireStoreWriter(root), error => error.code === 'STORE_BUSY');
  successorRelease();
  assert.equal((await readDecoded(root, '.bak')).settings, JSON.parse(settingsOf(1)).values[key]);
  assert.equal(existsSync(profileFile(root, '.sfs')), false, 'no promotion happened');
  await assertNoTemp(root);

  // A healthy retry promotes generation 2 without deleting generation 1.
  await writeAt(createSaveFileHost(root).request, 2, 1);
  assert.equal((await readDecoded(root, '.sfs')).settings, JSON.parse(settingsOf(2)).values[key]);
  assert.equal((await readDecoded(root, '.bak')).settings, JSON.parse(settingsOf(1)).values[key]);
  await assertNoTemp(root);
});

test('a dead lease release never masks the promotion error', async t => {
  const root = await seedGenerationOne(t);
  const broken = createSaveFileHost(root, {
    afterStep(at) {
      if (at !== 'backup') return;
      rmSync(lockOf(root), { recursive: true, force: true });
      throw new Error('disk full');
    },
  });
  await assert.rejects(writeAt(broken.request, 2, 1), error => error.message === 'disk full');
  assert.equal((await readDecoded(root, '.bak')).settings, JSON.parse(settingsOf(1)).values[key]);
  await assertNoTemp(root);
});

test('a dead lease release never flips a durable success into a failure', async t => {
  const root = await seedGenerationOne(t);
  const broken = createSaveFileHost(root, {
    afterStep(at) {
      // The lease dies after the durable barrier; the commit itself is done.
      if (at === 'directory') rmSync(lockOf(root), { recursive: true, force: true });
    },
  });
  await writeAt(broken.request, 2, 1);
  assert.equal((await readDecoded(root, '.sfs')).settings, JSON.parse(settingsOf(2)).values[key]);
  await assertNoTemp(root);
});

for (const step of ['rename', 'directory']) {
  test(`a failure after replacement at ${step} reports no durability and a retry keeps the verified generation`, async t => {
    const root = await seedGenerationOne(t);
    const broken = createSaveFileHost(root, {
      afterStep(at) { if (at === step) throw new Error('disk full'); },
    });
    // Never report durability before the barrier completes.
    await assert.rejects(writeAt(broken.request, 2, 1), error => error.message === 'disk full');
    await assertNoTemp(root);
    // The promoted generation is the verified one on disk; the retry must
    // move it to backup, never delete it.
    await writeAt(createSaveFileHost(root).request, 3, 2);
    assert.equal((await readDecoded(root, '.sfs')).generation, 3);
    const backup = await readDecoded(root, '.bak');
    assert.equal(backup.generation, 2);
    assert.equal(backup.settings, JSON.parse(settingsOf(2)).values[key]);
    await assertNoTemp(root);
  });
}
