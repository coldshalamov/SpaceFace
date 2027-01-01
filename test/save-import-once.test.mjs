import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { campaignHost, campaignStore } from './helpers/campaignStore.mjs';
import owner from './fixtures/save-import/owner.json' with { type: 'json' };
import { createSaveFileHost } from '../scripts/lib/saveFileHost.cjs';
import { createSaveFileStore } from '../src/save/store/saveFileStore.js';
import { importOnce as importFromStore } from '../src/save/store/importOnce.js';
import { prepareLegacyFlight } from '../src/save/store/legacyFlight.js';
import { saveWriterHarness } from './helpers/save-worker-bundle.mjs';
import { openPlayerProfile } from '../src/save/store/playerProfile.js';
import { encodeSavePayload, gzipEnvelopeJson } from '../src/save/saveWorker.js';
import { listCampaignSlots } from '../src/save/saveSlots.js';
import { campaignIo } from '../src/save/store/saveIoWorker.js';
import { latestContinueSave } from '../src/ui/screens/mainMenu.js';
import { loadRowIds } from '../src/ui/screens/saveLoad.js';
import { writeSwarmResume, swarmResumeFor } from '../src/systems/survivalRecords.js';

const importOnce = (store, browser) => importFromStore(store, browser, prepareLegacyFlight);
const copies = '.devshots/save-audit/copy-2026-12-14-owner-';
const legacyDir = copies + 'old-saves';
const envelopes = copies + 'browser-storage/envelopes';
const helios = 'env-1-auto-v26';
const auto = 'sf.save.auto';

// Only the projected facts from the two copies ship with the tests. Full player
// envelopes, settings and achievements stay in the local audit copies.
function flight(key, extra = {}) {
  const { version, savedAt, playtimeS, slot, seed, ship, sector, credits } = owner[key];
  return encodeSavePayload({ descriptor: { fmt: 'spaceface-save', version, savedAt, playtimeS, slot },
    data: { meta: { seed, createdAt: '', playtimeS }, player: { credits, ownedShips: [{ defId: ship }] },
      entities: { player: { type: 'ship', data: { defId: ship } } }, world: { currentSectorId: sector }, ...extra },
  }).json;
}

function storage(rows = {}) {
  const map = new Map(Object.entries(rows));
  return { get length() { return map.size; }, key: i => [...map.keys()][i],
    getItem: key => map.get(key) ?? null, setItem: (key, value) => map.set(key, value) };
}

test('the copied disk and browser saves both restore through the simulation, newest first',
  { skip: !existsSync(legacyDir) || !existsSync(envelopes) }, async t => {
    const { root, save, h } = await campaignHost(t);
    const files = createSaveFileStore(createSaveFileHost(root, { legacyDir }).request);
    const localStorage = storage({
      [auto]: await readFile(join(envelopes, 'env-2-auto-v32.json'), 'utf8'),
      'sf.recovery.auto': await readFile(join(envelopes, helios + '.json'), 'utf8'),
    });
    await importOnce(files, { localStorage });
    const cards = await save.listSlots();
    assert.equal((await files.campaignIds()).length, 2);
    assert.equal(Object.keys(cards).length, 4);
    const latest = latestContinueSave(cards);
    assert.equal(latest.meta.shipName, 'ship_wasp');
    assert.equal(latest.meta.playtimeS, 153);
    const older = loadRowIds(cards).find(id => cards[id]?.shipName === 'ship_kestrel');
    assert.equal(cards[older].playtimeS, 726);
    assert.equal(cards[older].version, 26);
    assert.equal(await save.loadAsync('latest'), true);
    assert.equal(h.state.world.currentSectorId, 'sector_ceres_belt');
    assert.equal(h.state.meta.seed, owner[auto].seed);
    assert.equal(await save.loadAsync(older), true);
    assert.equal(h.state.world.currentSectorId, 'sector_helios_prime');
    assert.equal(h.state.meta.seed, owner[helios].seed);
    assert.ok(await files.profile().read('settings'));
    assert.ok(await files.profile().read('achievements'));
    assert.ok(await files.swarm().read('meta'));
    assert.equal(await files.swarm().read('resume'), null);
  });

test('an incompatible legacy flight leaves one first-launch notice and an intact copy', async t => {
  const { store } = await campaignStore(t);
  const raw = flight('sf.save.3');
  const browser = { localStorage: storage({ 'sf.save.3': raw, 'sf.recovery.3': raw }) };
  assert.equal(await importOnce(store, browser), 'older_version');
  assert.deepEqual(await listCampaignSlots(store), {});
  const rows = await store.quarantine().list();
  assert.equal(rows.length, 1);
  assert.equal(new TextDecoder().decode((await store.quarantine().read(rows[0].slot)).payload), raw);
  assert.equal(await importOnce(store, browser), undefined);
});

test('a rejected mirror of a deleted slot stays quarantined without a title notice', async t => {
  const { store } = await campaignStore(t);
  const localStorage = storage({
    'sf.recovery.3': flight('sf.save.3'),
    'sf.save.deleted.3': JSON.stringify({ deletedAt: owner[auto].savedAt }),
  });
  assert.equal(await importOnce(store, { localStorage }), undefined);
  assert.equal((await store.quarantine().list()).length, 1);
});

test('Documents recovery, duplicate mirror, two rotations and a pre-window slot import once', async t => {
  const { root } = await campaignStore(t);
  const recoveredDir = join(root, 'Documents', 'SpaceFace');
  await mkdir(recoveredDir, { recursive: true });
  await writeFile(join(recoveredDir, 'SpaceFace-recovered-Helios.json'), flight(helios));
  await writeFile(join(recoveredDir, 'unrelated.json'), flight(auto));
  const store = createSaveFileStore(createSaveFileHost(root, { recoveredDir }).request);
  const localStorage = storage({
    [auto]: flight(auto), 'sf.save.3': flight('sf.save.3'), 'sf.save.index': '{}',
    'sf.recovery.auto': await gzipEnvelopeJson(flight('sf.recovery.auto')),
    'sf.recovery.index': await gzipEnvelopeJson(flight('sf.recovery.index')),
    'sf.save.quick': JSON.stringify({ ...JSON.parse(flight(auto)), slot: 'quick' }),
  });
  const { host } = saveWriterHarness(t);
  await importFromStore(store, { localStorage }, host.prepareLegacyFlight);
  const cards = await listCampaignSlots(store);
  const { meta } = latestContinueSave(cards);
  assert.equal((await store.campaignIds()).length, 2);
  assert.equal(Object.keys(cards).length, 5);
  assert.equal(cards[meta.campaignId + ':auto-2'].playtimeS, 107);
  assert.equal(cards[meta.campaignId + ':auto-3'].playtimeS, 77);
  assert.equal(cards[meta.campaignId + ':quick'].shipName, 'ship_wasp');
  assert.deepEqual((await store.quarantine().list()).map(row => row.header.card.reason), ['older_version']);
  await campaignIo(store, { op: 'erase' });
  await importOnce(store, { get localStorage() { throw new Error('rescanned browser'); } });
  assert.deepEqual(await listCampaignSlots(store), {});
});

test('only committed, hash-matched IndexedDB rotations qualify, even after a rejected pointer', async t => {
  const { store } = await campaignStore(t);
  const rows = new Map();
  function rotate(key, generation, text) {
    const buffer = new TextEncoder().encode(text).buffer;
    const sha256 = createHash('sha256').update(new Uint8Array(buffer)).digest('hex');
    rows.set('sf.generation.v1.auto.' + key, { generation, buffer, sha256 });
    return { slot: 'auto', generation, sha256, bytes: buffer.byteLength };
  }
  rotate('primary', 4, flight(helios));
  const pointer = rotate('recovery', 3, flight(auto));
  pointer.sha256 = '0'.repeat(64);
  pointer.recovery = rotate('older', 2, await gzipEnvelopeJson(flight('sf.recovery.auto')));
  const indexedDB = { open(name) {
    assert.equal(name, 'spaceface-save-blobs');
    const db = { close() {}, transaction: () => ({ objectStore: () => ({ get: key => request(rows.get(key)) }) }) };
    return request(db);
  } };
  function request(result) {
    const req = { result };
    queueMicrotask(() => req.onsuccess());
    return req;
  }
  await importOnce(store, { indexedDB, localStorage: storage({ 'sf.savepointer.v1.auto': JSON.stringify(pointer) }) });
  const cards = Object.values(await listCampaignSlots(store));
  assert.deepEqual(cards.map(c => c.playtimeS), [107]);
});

test('a contaminated primary stays outside campaigns and Continue offers its intact earlier flight', async t => {
  const { store } = await campaignStore(t);
  const bad = flight(auto, { run: { phase: 'playing', kind: 'survival', wave: 2 } });
  await importOnce(store, { localStorage: storage({
    [auto]: bad, 'sf.recovery.auto': flight('sf.recovery.auto'),
    'sf.save.quick': flight(helios), 'sf.save.deleted.quick': JSON.stringify({ deletedAt: owner[auto].savedAt }),
    'sf.recovery.index': flight(helios), 'sf.recovery.deleted.index': JSON.stringify({ deletedAt: owner[auto].savedAt }),
  }) });
  const cards = await listCampaignSlots(store);
  assert.equal(Object.keys(cards).length, 1);
  assert.equal(latestContinueSave(cards).meta.playtimeS, 107);
  const [entry] = await store.quarantine().list();
  assert.equal(entry.header.card.reason, 'swarm_run');
  assert.equal(new TextDecoder().decode((await store.quarantine().read(entry.slot)).payload), bad);
});

test('a second origin contributes its own history without resurrecting a deleted disk mirror', async t => {
  const { root } = await campaignStore(t);
  await writeFile(join(root, 'sf.save.auto.json'), flight(auto));
  const store = createSaveFileStore(createSaveFileHost(root, { legacyDir: root }).request);
  await assert.rejects(importOnce(store, { spacefaceShell: {}, get localStorage() { throw new Error('blocked'); } }),
    /blocked/);
  assert.equal(latestContinueSave(await listCampaignSlots(store)).meta.shipName, 'ship_wasp');
  await campaignIo(store, { op: 'erase' });
  await importOnce(store, { spacefaceShell: {}, localStorage: storage({ [auto]: flight(auto) }) });
  await importOnce(store, { localStorage: storage({ [auto]: flight(helios),
    'sf.recovery.auto': await gzipEnvelopeJson(flight(auto)) }) });
  assert.deepEqual(Object.values(await listCampaignSlots(store)).map(card => card.shipName), ['ship_kestrel']);
});

test('a failed import retries without replacing a campaign or mixing Swarm progress into Adventure', async t => {
  const { store, request } = await campaignStore(t);
  const interrupted = createSaveFileStore(message => {
    if (message.op === 'write' && message.slot === 'meta') throw new Error('disk full');
    return request(message);
  });
  const localStorage = storage({
    [auto]: flight(auto),
    'sf.save.crucible_meta': JSON.stringify({ fmt: 'spaceface-crucible-meta', schemaVersion: 2,
      data: { hangar: { bounty: 37 }, history: [] } }),
  });
  assert.ok(writeSwarmResume({ wave: 3, seed: 47, ship: { defId: 'ship_wasp' }, run: { wave: 2 } }, localStorage));
  await assert.rejects(importOnce(interrupted, { localStorage }), /disk full/);
  await importOnce(store, { localStorage });
  const [id] = await store.campaignIds();
  assert.equal((await store.campaign(id).list()).length, 1);
  assert.equal(await store.campaign(id).readBackup('auto'), null);
  const player = openPlayerProfile(store, 'test');
  await player.ready;
  assert.equal(swarmResumeFor({}, player).wave, 3);
  assert.equal(JSON.parse(player.getItem('sf.save.crucible_meta')).data.hangar.bounty, 37);
  assert.deepEqual((await store.swarm().list()).map(row => row.slot), ['meta', 'resume']);
});
