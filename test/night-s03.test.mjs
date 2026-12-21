// S03: no cross-call verified snapshot is kept between lists.
// listCampaignSlots re-reads the verified header rows (the host list reads
// and SHA-verifies every slot's whole .sfs bytes) on every sequential call,
// so a list after any mutation — in this realm or another, successful,
// failed, or partial — reflects the stored bytes. Concurrent lists still
// share one in-flight pass, and notifyCampaignChange() marks that pass
// dirty so a mutation landing mid-list forces one shared re-read instead
// of settling its waiters on pre-mutation rows. (A reused projection was
// only invalidated by the page realm's own receipt generation, which never
// reaches the save worker's module-local snapshot.)
// The fake backend below mirrors the host handler's list seam
// (src/save/store/saveFileStore.js createSaveHandler 'list'): per slot it
// reads the stored SFS bytes and verifies them with readSfsHeader — the
// decode entry counted here — returning the verified header row, or a
// damaged row when verification fails. No payload is inflated for a list.
import test from 'node:test';
import assert from 'node:assert/strict';
import { listCampaignSlots, notifyCampaignChange } from '../src/save/saveSlots.js';
import { slotCardFromEnvelopeData } from '../src/save/slotCard.js';
import { decodeSfs, encodeSfs, readSfsHeader } from '../src/save/store/sfsCodec.js';
import { CURRENT_VERSION } from '../src/data/saveVersion.js';

const encoder = new TextEncoder();

function flightEnv(slot, credits, savedAt) {
  return {
    fmt: 'spaceface-save', version: CURRENT_VERSION, savedAt, playtimeS: 60, slot,
    data: {
      meta: { seed: 4242, playtimeS: 60 },
      player: { credits, activeShipIndex: 0, ownedShips: [{ defId: 'ship_kestrel', fittings: [] }] },
      entities: { player: { type: 'ship', data: { defId: 'ship_kestrel' } } },
      world: { currentSectorId: 'sector_ceres_belt' },
    },
  };
}

// In-memory store with the exact surface listCampaignSlots consumes:
// campaignIds() plus campaign(id).list() rows of verified SFS headers.
function fakeStore() {
  const folders = new Map(); // campaignId -> Map(slot -> bytes)
  let decodes = 0;
  let gate = null;

  async function rowsFor(campaignId) {
    const folder = folders.get(campaignId);
    if (!folder) return [];
    const rows = [];
    for (const slot of [...folder.keys()].sort()) {
      decodes++;
      try {
        const header = await readSfsHeader(folder.get(slot));
        rows.push({ slot, header, recovery: false, hasBackup: false });
      } catch {
        rows.push({ slot, damaged: true });
      }
    }
    return rows;
  }

  const store = {
    async campaignIds() {
      return [...folders.entries()].filter(([, slots]) => slots.size > 0).map(([id]) => id).sort();
    },
    campaign(campaignId) {
      return {
        async list() {
          const rows = await rowsFor(campaignId);
          if (gate && !gate.used && gate.campaignId === campaignId) {
            gate.used = true;
            gate.enteredResolve();
            await gate.released;
          }
          return rows;
        },
      };
    },
  };

  async function put(campaignId, slot, credits, generation, savedAt = '2026-12-18T00:00:00.000Z') {
    const env = flightEnv(slot, credits, savedAt);
    const card = slotCardFromEnvelopeData(slot, env);
    const header = { kind: 'campaign', campaignId, schema: CURRENT_VERSION, gameVersion: 'night-s03',
      savedAt, playtime: 60, generation, card };
    const bytes = await encodeSfs(header, encoder.encode(JSON.stringify(env)));
    if (!folders.has(campaignId)) folders.set(campaignId, new Map());
    folders.get(campaignId).set(slot, bytes);
    return bytes;
  }

  // A committed write/delete lands through the page host receipt seam:
  // the mutation commits, then notifyCampaignChange() fires (pageSaveHost
  // settle). Tests call the two in that order; sequential lists re-read
  // either way, and the notify is what forces an in-flight list to re-read.
  async function commitPut(...args) {
    const bytes = await put(...args);
    notifyCampaignChange();
    return bytes;
  }
  function commitDelete(campaignId, slot) {
    folders.get(campaignId)?.delete(slot);
    notifyCampaignChange();
  }

  function armGate(campaignId) {
    let enteredResolve, releaseResolve;
    const entered = new Promise(resolve => { enteredResolve = resolve; });
    const released = new Promise(resolve => { releaseResolve = resolve; });
    gate = { campaignId, used: false, entered, released, enteredResolve, release: releaseResolve };
    return gate;
  }

  return {
    store, put, commitPut, commitDelete, armGate,
    bytes: (campaignId, slot) => folders.get(campaignId)?.get(slot),
    truncate: (campaignId, slot) => {
      const bytes = folders.get(campaignId).get(slot);
      folders.get(campaignId).set(slot, bytes.subarray(0, 40));
    },
    restore: (campaignId, slot, bytes) => folders.get(campaignId).set(slot, bytes),
    get decodes() { return decodes; },
  };
}

// Oracle: reopened authoritative bytes, fully decoded outside the list seam.
async function oracleCard(bytes) {
  const { header } = await decodeSfs(bytes);
  return { credits: header.card.credits, generation: header.generation, shipName: header.card.shipName };
}

test('every sequential list re-verifies; update and delete+recreate match authoritative bytes', async () => {
  const fake = fakeStore();
  await fake.put('alpha', 'quick', 1000, 1);

  const first = await listCampaignSlots(fake.store, 'alpha');
  assert.equal(fake.decodes, 1, 'first list verifies the slot once');
  assert.equal(first['alpha:quick'].credits, 1000);
  assert.equal(first['alpha:quick'].generation, 1);

  const second = await listCampaignSlots(fake.store, 'alpha');
  assert.equal(fake.decodes, 2, 'an unchanged folder re-verifies and returns identical cards');
  assert.deepEqual(second, first);

  await fake.commitPut('alpha', 'quick', 2500, 2, '2026-12-18T00:05:00.000Z');
  const updated = await listCampaignSlots(fake.store, 'alpha');
  assert.equal(fake.decodes, 3, 'mutation between lists decodes again');
  assert.equal(updated['alpha:quick'].credits, 2500);
  assert.equal(updated['alpha:quick'].generation, 2);
  assert.deepEqual(
    { credits: updated['alpha:quick'].credits, generation: updated['alpha:quick'].generation,
      shipName: updated['alpha:quick'].shipName },
    await oracleCard(fake.bytes('alpha', 'quick')));

  fake.commitDelete('alpha', 'quick');
  assert.deepEqual(await listCampaignSlots(fake.store, 'alpha'), {});
  assert.equal(fake.decodes, 3, 'an absent slot decodes nothing');

  // Recreated at generation 1 again (the prior file is gone): the next
  // list must decode the new file, not any earlier projection of the slot.
  await fake.commitPut('alpha', 'quick', 7777, 1, '2026-12-18T00:10:00.000Z');
  const recreated = await listCampaignSlots(fake.store, 'alpha');
  assert.equal(fake.decodes, 4, 'delete+recreate decodes the new file');
  assert.equal(recreated['alpha:quick'].credits, 7777);
  assert.equal(recreated['alpha:quick'].generation, 1);
  assert.deepEqual(
    { credits: recreated['alpha:quick'].credits, generation: recreated['alpha:quick'].generation,
      shipName: recreated['alpha:quick'].shipName },
    await oracleCard(fake.bytes('alpha', 'quick')));
});

test('an update landing during an in-flight list never publishes the stale snapshot', async () => {
  const fake = fakeStore();
  await fake.put('alpha', 'quick', 100, 1);
  const gate = fake.armGate('alpha');

  const originator = listCampaignSlots(fake.store, 'alpha');
  await gate.entered;
  assert.equal(fake.decodes, 1, 'the gated list captured the pre-update bytes');

  await fake.commitPut('alpha', 'quick', 999, 2, '2026-12-18T00:05:00.000Z');
  const joiner = listCampaignSlots(fake.store, 'alpha');
  gate.release();

  const [first, second] = await Promise.all([originator, joiner]);
  for (const cards of [first, second]) {
    assert.equal(cards['alpha:quick'].credits, 999, 'no waiter settles on the pre-update card');
    assert.equal(cards['alpha:quick'].generation, 2);
  }
  assert.deepEqual(
    { credits: first['alpha:quick'].credits, generation: first['alpha:quick'].generation,
      shipName: first['alpha:quick'].shipName },
    await oracleCard(fake.bytes('alpha', 'quick')));
  assert.equal(fake.decodes, 2, 'one discarded stale decode plus one shared fresh decode');

  const settled = await listCampaignSlots(fake.store, 'alpha');
  assert.equal(fake.decodes, 3, 'the next sequential list re-verifies; no snapshot is kept');
  assert.equal(settled['alpha:quick'].credits, 999);
});

test('interrupted-write bytes list as damaged, are never cached, and a repaired file lists correctly', async () => {
  const fake = fakeStore();
  const valid = await fake.put('alpha', 'quick', 100, 1);
  fake.truncate('alpha', 'quick');

  const damaged = await listCampaignSlots(fake.store, 'alpha');
  assert.equal(damaged['alpha:quick'].reason, 'damaged');
  assert.equal(fake.decodes, 1);

  const retried = await listCampaignSlots(fake.store, 'alpha');
  assert.equal(retried['alpha:quick'].reason, 'damaged');
  assert.equal(fake.decodes, 2, 'a failed verification is re-checked on the next list');

  fake.restore('alpha', 'quick', valid);
  const repaired = await listCampaignSlots(fake.store, 'alpha');
  assert.equal(fake.decodes, 3, 'the repaired bytes decode on the next list without a restart');
  assert.equal(repaired['alpha:quick'].reason, undefined);
  assert.equal(repaired['alpha:quick'].credits, 100);
  assert.deepEqual(
    { credits: repaired['alpha:quick'].credits, generation: repaired['alpha:quick'].generation,
      shipName: repaired['alpha:quick'].shipName },
    await oracleCard(valid));
});

test('the same slot name in a different folder or store keeps its own verified projection', async () => {
  const fake = fakeStore();
  await fake.put('alpha', 'quick', 111, 1);
  await fake.put('beta', 'quick', 222, 3);

  const first = await listCampaignSlots(fake.store, 'alpha');
  assert.equal(fake.decodes, 2, 'one verified decode per folder slot');
  assert.equal(first['alpha:quick'].credits, 111);
  assert.equal(first['beta:quick'].credits, 222);
  assert.equal(first['beta:quick'].generation, 3);

  const forBeta = await listCampaignSlots(fake.store, 'beta');
  assert.equal(fake.decodes, 4, 'both folders re-verify on the next sequential list');
  assert.equal(forBeta['alpha:quick'].active, false, 'each caller keeps its own active flags');
  assert.equal(forBeta['beta:quick'].active, true);
  assert.equal(forBeta['alpha:quick'].credits, 111);
  assert.equal(forBeta['beta:quick'].credits, 222);

  const other = fakeStore();
  await other.put('alpha', 'quick', 333, 1);
  const otherCards = await listCampaignSlots(other.store, 'alpha');
  assert.equal(other.decodes, 1, 'a different store is a different folder tree');
  assert.equal(otherCards['alpha:quick'].credits, 333);

  const again = await listCampaignSlots(fake.store, 'alpha');
  assert.equal(fake.decodes, 6, 'the first store is untouched by the second');
  assert.equal(again['alpha:quick'].credits, 111);
});
