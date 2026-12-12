// The resident template pool: a full bank must not evict a required hull for the next entrance.
// Eviction is by generation pin (the residency registry's live generation + sector pin), stale
// generations first; an unsatisfiable capture is refused by name instead of evicting a pin.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createReadyPackagedBodyCache, READY_BODY_LIMITS } from '../src/render/readyPackagedBodies.js';
import { createAssetResidencyRegistry } from '../src/render/residencyManager.js';
import { createSectorArchetypeBank } from '../src/render/sectorArchetypeBank.js';

function makeRoot() {
  const root = new THREE.Group();
  root.add(new THREE.Mesh(new THREE.BoxGeometry(4, 2, 3), new THREE.MeshStandardMaterial({ color: 0x8899aa })));
  return root;
}

function pinResidency() {
  const owners = new Map();
  const pins = new Map(); // assetKey -> { generation, pinned }
  return {
    owners,
    retain(key, owner) {
      owners.set(owner, key);
      if (!pins.has(key)) pins.set(key, { generation: 1, pinned: false });
      return true;
    },
    releaseOwner(owner) { owners.delete(owner); },
    templatePin(key) {
      const pin = pins.get(key);
      return pin ? { key, generation: pin.generation, pinned: pin.pinned } : null;
    },
    setPin(key, generation, pinned) { pins.set(key, { generation, pinned }); },
  };
}

function fixture(limits) {
  const residency = pinResidency();
  const cache = createReadyPackagedBodyCache({ residency, limits });
  const capture = (key, assetKey) => cache.capture(key, makeRoot(), {
    record: {
      residency: { key: assetKey },
      renderPackage: { released: false, evicted: false, onStale: () => () => {} },
    },
    fitRadius: 10, gpuAdmitted: true, admissionGeneration: cache.generation,
  });
  return { residency, cache, capture };
}

test('a pinned required template survives the bank filling past its old count limit', () => {
  const { residency, cache, capture } = fixture({ ...READY_BODY_LIMITS, templates: 2 });
  assert.equal(capture('first-hull', 'asset-first'), true);
  assert.equal(capture('filler-1', 'asset-f1'), true);
  // The next entrance leases its sector: the first hull's generation is pinned before more
  // templates arrive. Count-only LRU would evict it here (it is the oldest entry).
  residency.setPin('asset-first', 1, true);
  assert.equal(capture('filler-2', 'asset-f2'), true);
  assert.equal(cache.diagnostics().templates, 2);
  assert.equal(cache.diagnostics().pinnedTemplates, 1);
  assert.ok(cache.acquire('first-hull', { fitRadius: 10 }), 'the required hull is still there');
  assert.equal(cache.acquire('filler-1', { fitRadius: 10 }), null, 'the unpinned filler went instead');
});

test('stale generations evict before unpinned templates, pinned or not', () => {
  const { residency, cache, capture } = fixture({ ...READY_BODY_LIMITS, templates: 2 });
  capture('old-gen', 'asset-old');
  capture('current', 'asset-current');
  // The old asset was evicted and re-registered: generation 2 lives, generation 1 (the template's)
  // is dead. Even naming the key pinned cannot save a dead generation.
  residency.setPin('asset-old', 2, true);
  capture('next', 'asset-next');
  assert.equal(cache.acquire('old-gen', { fitRadius: 10 }), null);
  assert.ok(cache.acquire('current', { fitRadius: 10 }), 'the live unpinned template survived');
});

test('an all-pinned bank refuses the capture by name instead of evicting a required template', () => {
  const { residency, cache, capture } = fixture({ ...READY_BODY_LIMITS, templates: 1 });
  capture('required', 'asset-required');
  residency.setPin('asset-required', 1, true);
  assert.equal(capture('newcomer', 'asset-new'), false, 'no victim exists, so no capture');
  const failure = cache.diagnostics().lastCapacityFailure;
  assert.equal(failure.key, 'newcomer');
  assert.deepEqual(failure.blockedBy, ['required'], 'the refusal names the pinned blocker');
  assert.ok(cache.acquire('required', { fitRadius: 10 }), 'the required template was not evicted');
  residency.setPin('asset-required', 1, false); // its sector is disposed: the pin goes with it
  assert.equal(capture('newcomer', 'asset-new'), true);
  assert.equal(cache.acquire('required', { fitRadius: 10 }), null);
});

test('geometry borrowed by two templates is owned (and counted) once', () => {
  const { cache } = fixture(READY_BODY_LIMITS);
  const root = makeRoot();
  const record = (assetKey) => ({
    residency: { key: assetKey },
    renderPackage: { released: false, evicted: false, onStale: () => () => {} },
  });
  const opts = { record: record('asset-shared'), fitRadius: 10, gpuAdmitted: true, admissionGeneration: cache.generation };
  assert.equal(cache.capture('a', root, opts), true);
  const oneEntryBytes = cache.diagnostics().geometryBytes;
  assert.equal(cache.capture('b', root, { ...opts, record: record('asset-shared-2') }), true);
  assert.equal(cache.diagnostics().geometryBytes, oneEntryBytes, 'one geometry owns one byte charge');
  assert.equal(cache.diagnostics().geometries, 1);
  const limited = fixture({ ...READY_BODY_LIMITS, templates: 2, geometryBytes: oneEntryBytes * 2 });
  assert.equal(limited.cache.capture('old', root, opts), true);
  assert.equal(limited.capture('required', 'asset-required'), true);
  limited.residency.setPin('asset-required', 1, true);
  root.add(makeRoot().children[0]);
  assert.equal(limited.cache.capture('larger', root, { ...opts, record: record('larger') }), false,
    'losing the last old reference must charge both geometries against the budget');
  assert.equal(limited.cache.diagnostics().geometryBytes, oneEntryBytes);
  cache.clear();
  assert.equal(cache.diagnostics().geometryBytes, 0);
});

test('the real registry pin: a sector lease pins its generation, disposing the old sector does not lose it', () => {
  const residency = createAssetResidencyRegistry();
  const resource = () => ({ byteSize: 4096, dispose() {} });
  residency.registerAsset('asset-required', [resource()]);
  residency.retain('asset-required', { id: 'new-sector-prewarm' }, { role: 'sector-prewarm', sectorId: 'sector_new' });
  residency.registerAsset('asset-old-sector', [resource()]);
  residency.retain('asset-old-sector', { id: 'old-sector-prewarm' }, { role: 'sector-prewarm', sectorId: 'sector_old' });
  assert.equal(residency.templatePin('asset-required').pinned, false, 'unpinned until its sector leases');
  residency.pinSectorResidency('sector_new');
  residency.pinSectorResidency('sector_old');
  assert.equal(residency.templatePin('asset-required').pinned, true);

  const cache = createReadyPackagedBodyCache({ residency, limits: { ...READY_BODY_LIMITS, templates: 2 } });
  const capture = (key, assetKey) => cache.capture(key, makeRoot(), {
    record: {
      residency: { key: assetKey },
      renderPackage: { released: false, evicted: false, onStale: () => () => {} },
    },
    fitRadius: 10, gpuAdmitted: true, admissionGeneration: cache.generation,
  });
  assert.equal(capture('required', 'asset-required'), true);
  for (const name of ['filler-1', 'filler-2']) {
    residency.registerAsset(`asset-${name}`, [resource()]);
    assert.equal(capture(name, `asset-${name}`), true);
  }
  assert.ok(cache.acquire('required', { fitRadius: 10 }), 'revisiting the first required hull works');

  // Dispose the old sector (its pin and its prewarm owner go): the required hull, claimed by the
  // new sector, keeps its generation pin and stays resident.
  residency.unpinSectorResidency('sector_old');
  residency.releaseOwner({ id: 'old-sector-prewarm' }, 'sector-disposed');
  assert.equal(residency.templatePin('asset-required').pinned, true);
  residency.registerAsset('asset-after', [resource()]);
  assert.equal(capture('after', 'asset-after'), true);
  assert.ok(cache.acquire('required', { fitRadius: 10 }), 'disposing the old sector did not lose it');

  // Once its own sector is disposed too, the template becomes evictable again (oldest generation).
  residency.unpinSectorResidency('sector_new');
  assert.equal(residency.templatePin('asset-required').pinned, false);
  residency.registerAsset('asset-last', [resource()]);
  assert.equal(capture('last', 'asset-last'), true);
  assert.equal(cache.acquire('required', { fitRadius: 10 }), null);
});

test('a sector load that cannot deliver names the failed keys and families, and still settles', async () => {
  const sectorId = 'sector_ceres_belt';
  const files = [`wholeships/${sectorId}_good.glb`, `wholeships/${sectorId}_bad.glb`];
  const warnings = [];
  const bank = createSectorArchetypeBank({
    residency: { pinSectorResidency: () => true, unpinSectorResidency: () => true, releaseOwner: () => {}, pinnedSectorIds: () => [] },
    stackFor: ({ sectorId: sid }) => [
      { tier: 'mode', manifestId: 'mode:adventure', files: [], rows: [] },
      { tier: 'sector', manifestId: `manifest:${sid}`, files, rows: [{ family: 'enemy-hull', id: sid, files }] },
    ],
    warn: (msg) => warnings.push(msg),
  });
  const handle = bank.loadSector(sectorId, {
    owner: 'arrival',
    loadItem: async (item) => {
      if (item.key.endsWith('_bad.glb')) throw new Error('decode failed');
      return {};
    },
  });
  const receipt = await handle.ready;
  assert.equal(receipt.failed, 1);
  assert.deepEqual(receipt.failedKeys, [`wholeships/${sectorId}_bad.glb`]);
  assert.deepEqual(receipt.failedFamilies, ['enemy-hull']);
  assert.deepEqual(bank.loadFailure(sectorId), {
    sectorId,
    failedKeys: [`wholeships/${sectorId}_bad.glb`],
    failedFamilies: ['enemy-hull'],
  }, 'recovery can name the missing mandatory piece');
  assert.equal(bank.isSectorLoaded(sectorId), true, 'a failed file settles the load, never freezes the veil');
  assert.ok(warnings.some((msg) => msg.includes('_bad.glb') && msg.includes('enemy-hull')),
    'the veil-side warning names the offending key and family');
});
