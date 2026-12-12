import test from 'node:test';
import assert from 'node:assert/strict';
import { createSectorArchetypeBank, wireSectorLoaderTriggers } from '../src/render/sectorArchetypeBank.js';
import { applySectorExitResidency, createAssetResidencyRegistry } from '../src/render/residencyManager.js';

function route() {
  const residency = createAssetResidencyRegistry();
  const bank = createSectorArchetypeBank({
    residency,
    getPresetId: () => 'phone',
    fileBytesEstimate: 30 * 1024 * 1024,
    stackFor: ({ sectorId }) => {
      const mode = { tier: 'mode', files: ['pilot.glb'], rows: [] };
      if (!sectorId) return [mode];
      const files = ['shared.glb', ...[1, 2, 3].map(i => sectorId + i + '.glb')];
      return [mode, { tier: 'sector', manifestId: sectorId, files, rows: [{ family: 'enemy-hull', id: sectorId, files }] }];
    },
  });
  const handlers = new Map();
  wireSectorLoaderTriggers((type, fn) => handlers.set(type, fn), () => bank, { world: { currentSectorId: 'home' } });
  return { bank, residency, emit: (type, payload) => handlers.get(type)(payload) };
}

test('an interrupted decode cannot finish a same-sector retry or overwrite its failure receipt', async () => {
  for (const reset of ['abort', 'retarget', 'reset']) {
    const { bank, emit } = route();
    const started = Promise.withResolvers();
    const delayed = Promise.withResolvers();
    const old = bank.prefetchSector('port', { concurrency: 1, loadItem: (_, ctx) => {
      started.resolve(ctx);
      return delayed.promise;
    } });
    const previous = await started.promise;
    if (reset === 'abort') emit('jump:chargeAbort');
    if (reset === 'retarget') emit('jump:chargeStart', { targetSectorId: 'other' });
    if (reset === 'reset') bank.releaseAll();
    const next = bank.prefetchSector('port', { loadItem: async () => ({}) });
    assert.notEqual(next.ready, old.ready);
    assert.equal(old.cancel(), false);
    assert.equal(previous.isActive(), false);
    assert.equal((await next.ready).requested, 4);
    delayed.resolve(null);
    assert.equal((await old.ready).aborted, true);
    assert.equal(bank.isSectorLoaded('port'), true);
    assert.equal(bank.loadFailure('port'), null);
    bank.dispose();
  }
});

test('charge, crossing and arrival share one budgeted runway while the departure stays resident', async () => {
  const { bank, residency, emit } = route();
  bank.beginArrival('home', 1);
  await bank.loadSector('home', { loadItem: async () => ({}) }).ready;
  bank.noteTouchDraw('home', 1);
  const delayed = Promise.withResolvers();
  const files = [];
  const handle = bank.prefetchSector('port', { loadItem: item => {
    files.push(item.key);
    return delayed.promise;
  } });
  emit('sector:membershipCandidate', { sectorId: 'port' });
  emit('jump:chargeAbort');
  await Promise.resolve();
  assert.equal(files.length, 1, 'the mode and departure reserve 150 of 180 MB');
  assert.equal(bank.isSectorLoaded('port'), false);
  applySectorExitResidency(residency, 'home', {
    transferPin: true, deferWarmMint: true, deferBudgetEnforce: true,
    driveCacheCleanup: (_a, _b, mint) => { for (const _ of mint) {} },
  });
  assert.deepEqual(residency.pinnedSectorIds().toSorted(), ['home', 'port']);
  bank.beginArrival('port', 2);
  const arrival = bank.loadSector('port');
  assert.equal(arrival.ready, handle.ready);
  delayed.resolve({});
  assert.equal((await arrival.ready).requested, 3, 'only the non-shared files decode');
  assert.equal(new Set(files).size, 3);
  assert.deepEqual(residency.pinnedSectorIds(), ['port']);
  assert.equal(bank.noteTouchDraw('home', 1), false);
  assert.equal(bank.isSectorReady('home'), false);
  assert.equal(bank.noteTouchDraw('port', 2), true);
  bank.beginArrival('port', 2);
  assert.equal(bank.isSectorReady('port'), true);
  bank.beginArrival('home', 3);
  assert.equal((await bank.loadSector('home').ready).requested, 0);
  assert.equal(bank.noteTouchDraw('home', 1), false);
  assert.equal(bank.isSectorReady('home'), false);
  bank.dispose();
});
