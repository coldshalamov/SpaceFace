// The sector loader (createSectorArchetypeBank): prefetch during the jump charge, load behind the
// tunnel, release on abort, and the bounded LRU. Pure: a fake residency, a fake stack and a fake
// file loader; the real SECTORS adjacency.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createSectorArchetypeBank } from '../src/render/sectorArchetypeBank.js';

const MB = 1024 * 1024;

function fakeStack(sectorId) {
  const files = [0, 1, 2, 3].map((i) => `wholeships/${sectorId}_${i}.glb`);
  return [
    { tier: 'mode', manifestId: 'mode:adventure', files: ['wholeships/mode_0.glb'], rows: [] },
    {
      tier: 'sector', manifestId: `manifest:${sectorId}`, files,
      rows: [{ family: 'enemy-hull', id: sectorId, files }],
    },
  ];
}

function setup({ presetId = 'medium', fileMB = 50 } = {}) {
  const calls = [];
  const pins = new Set();
  const released = [];
  const residency = {
    pinSectorResidency: (id) => { pins.add(id); return true; },
    unpinSectorResidency: (id) => pins.delete(id),
    releaseOwner: (owner, reason) => released.push([owner.sectorId, reason]),
  };
  const bank = createSectorArchetypeBank({
    residency,
    stackFor: ({ sectorId, mode }) => (mode === 'adventure' && sectorId ? fakeStack(sectorId) : [fakeStack('x')[0]]),
    getPresetId: () => presetId,
    fileBytesEstimate: fileMB * MB,
    warn: () => {},
  });
  const loadItem = async (item, ctx) => { calls.push(`${ctx.sectorId}:${item.key}`); return {}; };
  return { bank, calls, pins, released, loadItem };
}

const HELIOS = 'sector_helios_prime';
const CERES = 'sector_ceres_belt';
const TETHYS = 'sector_tethys_junction';
const VESTA = 'sector_vesta_forge';
const PALLAS = 'sector_pallas_drift';

test('prefetch then load decodes every file once', async () => {
  const { bank, calls, loadItem } = setup();
  const first = bank.prefetchSector(CERES, { owner: 'charge', loadItem });
  await first.ready;
  assert.equal(calls.length, 4);
  const second = bank.loadSector(CERES, { owner: 'charge', loadItem });
  await second.ready;
  assert.equal(calls.length, 4, 'the load repeats nothing the prefetch finished');
  assert.equal(bank.isSectorLoaded(CERES), true);
});

test('two prefetch calls for one sector share one run', async () => {
  const { bank, calls, loadItem } = setup();
  const a = bank.prefetchSector(CERES, { owner: 'charge', loadItem });
  const b = bank.prefetchSector(CERES, { owner: 'charge', loadItem });
  assert.equal(a.ready, b.ready);
  await a.ready;
  assert.equal(calls.length, 4);
  assert.deepEqual(a.manifestIds, [`manifest:${CERES}`]);
});

test('a cancelled charge keeps the files cached, drops the pin and leaves the sector evictable', async () => {
  const { bank, calls, pins, loadItem } = setup();
  const handle = bank.prefetchSector(CERES, { owner: 'charge', loadItem });
  assert.equal(pins.has(CERES), true);
  await handle.ready;
  bank.releaseSector(null, { owner: 'charge' });
  assert.equal(pins.has(CERES), false, 'no owner holds the sector, so the pin goes');
  assert.deepEqual(bank.leaseTable(), {});
  assert.equal(bank.isSectorLoaded(CERES), true, 'decoded files stay cached');
  const again = bank.prefetchSector(CERES, { owner: 'charge', loadItem });
  await again.ready;
  assert.equal(calls.length, 4, 'a second jump to the same sector decodes nothing');
});

test('retargeting releases the first charge lease before leasing the second', async () => {
  const { bank, pins, loadItem } = setup();
  bank.prefetchSector(CERES, { owner: 'charge', loadItem });
  bank.prefetchSector(TETHYS, { owner: 'charge', loadItem });
  assert.equal(pins.has(CERES), false);
  assert.equal(pins.has(TETHYS), true);
  assert.deepEqual(bank.leaseTable(), { charge: TETHYS });
});

test('releaseSector with no lease is a no-op', () => {
  const { bank } = setup();
  assert.equal(bank.releaseSector(null, { owner: 'charge' }), false);
  assert.equal(bank.releaseSector(CERES, { owner: 'charge' }), false);
});

test('a release mid-load stops the remaining files and never marks the sector loaded', async () => {
  const { bank, loadItem } = setup();
  const handle = bank.prefetchSector(CERES, { owner: 'charge', loadItem, concurrency: 1 });
  bank.releaseSector(null, { owner: 'charge' });
  await handle.ready;
  assert.equal(bank.isSectorLoaded(CERES), false);
});

test('LRU never evicts the current or a leased sector and evicts non-adjacent before adjacent', async () => {
  // 50 MB a file, four files a sector = 200 MB a sector; the 512 MB budget less the mode tier holds two.
  const { bank, released, loadItem } = setup();
  await bank.loadSector(HELIOS, { owner: 'arrival', loadItem }).ready;
  bank.beginArrival(HELIOS, 1);
  // PALLAS is not adjacent to Helios; CERES is.
  await bank.prefetchSector(PALLAS, { owner: 'charge', loadItem }).ready;
  bank.releaseSector(null, { owner: 'charge' });
  await bank.prefetchSector(CERES, { owner: 'charge', loadItem }).ready;
  bank.releaseSector(null, { owner: 'charge' });
  // Over budget now (three sectors, 600 MB): the non-adjacent unleased one goes, the adjacent one stays.
  const evicted = released.filter(([, reason]) => reason === 'sector-load-evicted').map(([id]) => id);
  assert.deepEqual(evicted, [PALLAS]);
  assert.equal(bank.leaseTable().arrival, HELIOS, 'the current sector keeps its lease');
  await bank.prefetchSector(VESTA, { owner: 'charge', loadItem }).ready;
  const afterVesta = released.filter(([, reason]) => reason === 'sector-load-evicted').map(([id]) => id);
  assert.ok(!afterVesta.includes(HELIOS), 'the sector the player stands in is never evicted');
  assert.ok(!afterVesta.includes(VESTA), 'a leased destination is never evicted');
});

test('the phone budget keeps the current sector plus one destination', async () => {
  const { bank, released, loadItem } = setup({ presetId: 'phone' });
  await bank.loadSector(HELIOS, { owner: 'arrival', loadItem }).ready;
  bank.beginArrival(HELIOS, 1);
  await bank.prefetchSector(CERES, { owner: 'charge', loadItem }).ready;
  assert.equal(released.filter(([, reason]) => reason === 'sector-load-evicted').length, 0);
  assert.deepEqual(bank.leaseTable(), { arrival: HELIOS, charge: CERES });
});

test('ready needs the files settled and the arrival epoch\'s touch draw', async () => {
  const { bank, loadItem } = setup();
  await bank.loadSector(CERES, { owner: 'charge', loadItem }).ready;
  bank.beginArrival(CERES, 7);
  assert.equal(bank.isSectorReady(CERES), false, 'files settled but the touch draw has not run');
  assert.equal(bank.noteTouchDraw(CERES, 6), false, 'a superseded epoch cannot mark this arrival drawn');
  assert.equal(bank.isSectorReady(CERES), false);
  assert.equal(bank.noteTouchDraw(CERES, 7), true);
  assert.equal(bank.isSectorReady(CERES), true);
  assert.deepEqual(bank.leaseTable(), { arrival: CERES }, 'the charge lease folded into the arrival lease');
});

test('a file that fails to load settles the run instead of holding the veil', async () => {
  const { bank } = setup();
  const failing = async () => { throw new Error('decode failed'); };
  const handle = bank.loadSector(CERES, { owner: 'charge', loadItem: failing });
  const outcome = await handle.ready;
  assert.equal(outcome.failed, 4);
  assert.equal(bank.isSectorLoaded(CERES), true);
});

test('Continue prefetch folds into the arrival lease on a matching sector:enter', async () => {
  const { bank, calls, pins, loadItem } = setup();
  // The live producer (warmPaths._prefetchSaveEnvelopeVisuals) warms the saved sector as
  // 'continue'; loadSector with the fixture loader is that same call.
  const prior = bank.loadSector(CERES, { owner: 'continue', loadItem });
  bank.beginArrival(CERES, 7);
  const matching = bank.loadSector(CERES, { owner: 'arrival', loadItem });
  assert.equal(matching.ready, prior.ready, 'the arrival load joins the Continue prefetch instead of restarting it');
  await matching.ready;
  assert.equal(calls.length, 4, 'no file is decoded twice');
  assert.deepEqual(bank.leaseTable(), { arrival: CERES }, 'no stale continue owner remains next to arrival');
  assert.equal(prior.cancel(), false, 'the folded Continue handle can no longer release the sector');
  assert.deepEqual(bank.leaseTable(), { arrival: CERES });
  assert.equal(pins.has(CERES), true, 'the active sector stays pinned under arrival');
  assert.equal(bank.isSectorLoaded(CERES), true);
  assert.equal(bank.isSectorReady(CERES), false, 'epoch 7 still needs its fenced touch draw');
  assert.equal(bank.noteTouchDraw(CERES, 6), false);
  assert.equal(bank.isSectorReady(CERES), false);
  assert.equal(bank.noteTouchDraw(CERES, 7), true);
  assert.equal(bank.isSectorReady(CERES), true);
});

test('a different arrival drops the Continue preview, evictable under the phone budget, and it stays gone after departure', async () => {
  const { bank, calls, pins, released, loadItem } = setup({ presetId: 'phone' });
  const prior = bank.loadSector(CERES, { owner: 'continue', loadItem });
  await prior.ready;
  assert.deepEqual(bank.leaseTable(), { continue: CERES });
  assert.equal(pins.has(CERES), true);

  bank.beginArrival(HELIOS, 8);
  assert.deepEqual(bank.leaseTable(), { arrival: HELIOS }, 'the previewed sector is not left leased to continue');
  assert.equal(prior.cancel(), false);
  assert.equal(pins.has(CERES), false, 'dropping continue unpins the preview once arrival holds a different sector');
  assert.equal(pins.has(HELIOS), true, 'the active sector stays pinned');
  const evictedAfterArrival = released.filter(([, reason]) => reason === 'sector-load-evicted').map(([id]) => id);
  assert.deepEqual(evictedAfterArrival, [CERES], 'the prior preview is evicted under the phone budget');

  await bank.loadSector(HELIOS, { owner: 'arrival', loadItem }).ready;
  assert.equal(calls.length, 8, 'CERES decoded once as preview and HELIOS once as arrival');
  assert.equal(bank.noteTouchDraw(HELIOS, 8), true);
  assert.equal(bank.isSectorReady(HELIOS), true);

  // Subsequent departure: arriving in TETHYS releases HELIOS from arrival.
  bank.beginArrival(TETHYS, 9);
  assert.deepEqual(bank.leaseTable(), { arrival: TETHYS }, 'continue does not resurface after departure');
  assert.equal(pins.has(HELIOS), false);
  assert.equal(pins.has(TETHYS), true, 'the new active sector stays pinned');
  const evictedAfterDeparture = released.filter(([, reason]) => reason === 'sector-load-evicted').map(([id]) => id);
  assert.deepEqual(evictedAfterDeparture, [CERES, HELIOS]);
});
