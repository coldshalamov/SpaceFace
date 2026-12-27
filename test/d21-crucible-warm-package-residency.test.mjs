import test from 'node:test';
import assert from 'node:assert/strict';
import { createCrucibleWarmPackageResidency } from '../src/render/crucibleWarmPackageResidency.js';
import { createAssetResidencyRegistry } from '../src/render/residencyManager.js';

// Ledger D21 — the bounded roster warm instantiated census packages with no live owner retain,
// so a cache/bootstrap-only package threw "must be retained before creating an instance" and the
// roster paid full acquire on first spawn. The warm path now retains under a dedicated owner,
// re-acquires a stale package through the normal loader, and releases the owner at teardown.

test('a cache/bootstrap-only package is retained before createInstance and released on teardown', async () => {
  const calls = [];
  const pkg = {
    retain(owner, meta) { calls.push(['retain', owner, meta]); return true; },
    createInstance(options) {
      calls.push(['createInstance', options]);
      return { root: { name: 'root' }, dispose() {} };
    },
  };
  const released = [];
  const residency = {
    releaseOwner: (owner, reason) => released.push([owner, reason]),
  };
  const warm = createCrucibleWarmPackageResidency({ residency, profile: 'crucible' });
  const record = { renderPackage: pkg, assetId: 'sf.render.kestrel' };
  const kept = await warm.retainForInstance(
    { record, url: 'parts/kestrel.glb', slot: 'hull' },
    { loadPart: () => { throw new Error('retained package must not reload'); }, sectorId: 'sec' },
  );
  assert.equal(kept, record);
  assert.equal(warm.retained, true);
  pkg.createInstance(warm.instanceOptions({ name: 'SF_CrucibleWarm_kestrel', residencyRole: 'crucible-roster-warm' }));
  const kinds = calls.map(([kind]) => kind);
  assert.ok(kinds.indexOf('retain') < kinds.indexOf('createInstance'), 'retain must precede createInstance');
  assert.equal(calls[0][1], warm.owner, 'retain runs under the dedicated warm owner');
  assert.equal(calls[1][1].residencyOwner, warm.owner, 'instance retains under the same owner');
  warm.release('render-boundary-disposed');
  assert.equal(released.length, 1);
  assert.equal(released[0][0], warm.owner, 'teardown releases the dedicated warm owner');
  assert.equal(warm.retained, false);
});

test('a released package re-acquires through the normal loader instead of skipping', async () => {
  const stale = {
    retain() { return false; },   // released/evicted — package owner is gone
    createInstance() { throw new Error('must be retained before creating an instance'); },
  };
  const freshPkg = {
    retain() { return true; },
    createInstance() { return { root: {}, dispose() {} }; },
  };
  const freshRecord = { renderPackage: freshPkg, assetId: 'sf.render.kestrel' };
  const loads = [];
  const warm = createCrucibleWarmPackageResidency({ residency: { releaseOwner() {} } });
  const kept = await warm.retainForInstance(
    { record: { renderPackage: stale, assetId: 'sf.render.kestrel' }, url: 'parts/kestrel.glb', slot: 'hull' },
    { loadPart: async (url, options) => { loads.push([url, options]); return freshRecord; }, sectorId: 'sec' },
  );
  assert.equal(kept, freshRecord, 'the re-acquired record replaces the stale census record');
  assert.equal(loads.length, 1);
  assert.equal(loads[0][0], 'parts/kestrel.glb');
  assert.equal(loads[0][1].residencyOwner, warm.owner, 're-acquire retains under the warm owner');
  assert.equal(loads[0][1].residencyRole, 'crucible-roster-warm');
  assert.equal(warm.retained, true);
});

test('a failed re-acquire keeps the stale record so the warm warn path still reports it', async () => {
  const stale = { retain() { return false; }, createInstance() { throw new Error('gone'); } };
  const record = { renderPackage: stale, assetId: 'sf.render.kestrel' };
  const warm = createCrucibleWarmPackageResidency({ residency: null });
  const kept = await warm.retainForInstance(
    { record, url: 'parts/kestrel.glb', slot: '*' },
    { loadPart: async () => null, sectorId: null },
  );
  assert.equal(kept, record);
  assert.equal(warm.retained, false);
});

test('release during a shared in-flight re-acquire drains the late lease exactly once', async () => {
  const releases = [];
  let resolveLoad;
  const pending = new Promise((resolve) => { resolveLoad = resolve; });
  let loads = 0;
  const stale = { retain() { return false; } };
  const freshRecord = {
    renderPackage: {
      retain() { return true; },
      createInstance() { return { root: {}, dispose() {} }; },
    },
  };
  const warm = createCrucibleWarmPackageResidency({
    residency: { releaseOwner(owner, reason) { releases.push([owner, reason]); } },
  });
  const request = {
    record: { renderPackage: stale, assetId: 'sf.render.kestrel' },
    url: 'parts/kestrel.glb', slot: 'hull',
  };
  const loadPart = () => { loads += 1; return pending; };
  const first = warm.retainForInstance(request, { loadPart, sectorId: 'sec' });
  const second = warm.retainForInstance(request, { loadPart, sectorId: 'sec' });
  await Promise.resolve();
  assert.equal(loads, 1, 'equal in-flight requests share one reload');
  warm.release('opening-warm-released');
  assert.equal(releases.length, 1, 'release drains the owner immediately');
  resolveLoad(freshRecord);
  assert.deepEqual(await Promise.all([first, second]), [request.record, request.record],
    'a released warm never publishes the late record');
  assert.equal(releases.length, 2, 'both waiters share one late lease drain');
  assert.equal(releases[1][1], 'opening-warm-released');
  warm.release('repeat');
  assert.equal(releases.length, 2, 'repeat release stays terminal');
});

test('warm teardown releases its package owner while another consumer stays resident', async () => {
  const residency = createAssetResidencyRegistry();
  let disposals = 0;
  const key = 'render-package:warm-shared';
  const resource = { label: 'package', userData: {}, byteSize: 256, dispose() { disposals += 1; } };
  residency.registerAsset(key, [resource]);
  const cacheOwner = { type: 'package-cache' };
  const liveOwner = { type: 'live-boundary' };
  residency.retain(key, cacheOwner, { role: 'render-package-cache', decodeWarm: true });
  residency.retain(key, liveOwner, { role: 'current-sector' });
  const warm = createCrucibleWarmPackageResidency({ residency });
  const pkg = {
    retain(owner, meta) { return residency.retain(key, owner, meta); },
    createInstance() { return { root: {}, dispose() {} }; },
  };
  const record = { renderPackage: pkg, assetId: 'sf.render.kestrel' };
  const kept = await warm.retainForInstance(
    { record, url: 'parts/kestrel.glb', slot: 'hull' },
    { loadPart: () => assert.fail('resident package must not reload'), sectorId: 'sec' },
  );
  assert.equal(kept, record);
  const before = residency.diagnostics().assets.find((asset) => asset.key === key);
  assert.ok(before.roles.includes('crucible-roster-warm'));
  assert.ok(before.roles.includes('current-sector'));

  warm.release('opening-warm-released');
  const after = residency.diagnostics().assets.find((asset) => asset.key === key);
  assert.ok(after, 'the shared live consumer keeps the package resident');
  assert.equal(after.roles.includes('crucible-roster-warm'), false,
    'the warm owner lease is gone after release');
  assert.ok(after.roles.includes('current-sector'));
  assert.equal(disposals, 0, 'shared resources are not disposed while a consumer remains');

  warm.release('repeat');
  assert.equal(residency.diagnostics().assets.find((asset) => asset.key === key)
    .roles.includes('crucible-roster-warm'), false, 'repeat release cannot change the owner set');
  residency.releaseOwner(liveOwner, 'boundary-departed');
  assert.equal(disposals, 0, 'the cache lease still holds the package');
  residency.releaseOwner(cacheOwner, 'cache-released');
  assert.equal(disposals, 1, 'the final release disposes the package exactly once');
});
