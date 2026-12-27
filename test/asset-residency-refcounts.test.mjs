import test from 'node:test';
import assert from 'node:assert/strict';
// The real 30-sector WebGL run lives in asset-residency-traversal.browser.mjs
// and runs separately in the endurance workflow.
import {
  createAssetResidencyRegistry,
  protectSharedGpuResource,
} from '../src/render/residencyManager.js';

function gpuResource(label, byteSize = 1024) {
  let disposals = 0;
  const resource = {
    label,
    userData: {},
    byteSize,
    dispose() { disposals++; },
  };
  return { resource, disposals: () => disposals };
}

function register(registry, key, fixtures, options = {}) {
  return registry.registerAsset(key, fixtures.map((fixture) => fixture.resource), {
    byteSize: fixtures.reduce((sum, fixture) => sum + fixture.resource.byteSize, 0),
    ...options,
  });
}

test('exact owner refcounts restore and call original disposer only after the last release', () => {
  const registry = createAssetResidencyRegistry();
  const geometry = gpuResource('geometry', 12);
  const material = gpuResource('material', 4);
  protectSharedGpuResource(geometry.resource);
  protectSharedGpuResource(material.resource);
  register(registry, 'ship:kestrel', [geometry, material]);

  const flight = { name: 'flight-boundary' };
  const preview = { name: 'preview-boundary' };
  assert.equal(registry.retain('ship:kestrel', flight, { role: 'player', sectorId: 'helios' }), true);
  assert.equal(registry.retain('ship:kestrel', flight, { role: 'player', sectorId: 'helios' }), false,
    'duplicate retain by one owner is idempotent');
  assert.equal(registry.retain('ship:kestrel', preview, { role: 'preview' }), true);
  geometry.resource.dispose();
  assert.equal(geometry.disposals(), 0, 'ordinary graph cleanup remains harmless while shared');

  registry.releaseOwner(flight, 'sector-departed');
  assert.equal(geometry.disposals(), 0);
  assert.equal(registry.diagnostics().assets[0].refCount, 1);
  registry.releaseOwner(preview, 'preview-closed');
  assert.equal(geometry.disposals(), 1);
  assert.equal(material.disposals(), 1);
  geometry.resource.dispose();
  assert.equal(geometry.disposals(), 1, 'later parent graph teardown cannot double-dispose the resource');
  assert.equal(registry.diagnostics().residentAssets, 0);
  assert.deepEqual(
    registry.diagnostics().events.filter((event) => event.type === 'asset-evicted').map((event) => event.key),
    ['ship:kestrel'],
  );
});

test('resources shared across assets survive cross-owner release and dispose exactly once', () => {
  const registry = createAssetResidencyRegistry();
  const sharedGeometry = gpuResource('shared-geometry', 16);
  const sharedTexture = gpuResource('shared-texture', 32);
  const materialA = gpuResource('material-a', 4);
  const materialB = gpuResource('material-b', 4);
  for (const fixture of [sharedGeometry, sharedTexture, materialA, materialB]) {
    protectSharedGpuResource(fixture.resource);
  }
  register(registry, 'asset:a', [sharedGeometry, sharedTexture, materialA]);
  register(registry, 'asset:b', [sharedGeometry, sharedTexture, materialB]);
  const ownerA = {};
  const ownerB = {};
  registry.retain('asset:a', ownerA, { sectorId: 'a' });
  registry.retain('asset:b', ownerB, { sectorId: 'b' });

  registry.releaseOwner(ownerA, 'gone');
  assert.equal(materialA.disposals(), 1);
  assert.equal(sharedGeometry.disposals(), 0);
  assert.equal(sharedTexture.disposals(), 0);
  registry.releaseOwner(ownerB, 'gone');
  assert.equal(materialB.disposals(), 1);
  assert.equal(sharedGeometry.disposals(), 1);
  assert.equal(sharedTexture.disposals(), 1);
});

test('a live cache key cannot be replaced by a second decoded resource generation', () => {
  const registry = createAssetResidencyRegistry();
  const first = gpuResource('first-generation', 16);
  const second = gpuResource('second-generation', 16);
  register(registry, 'asset:stable-key', [first]);
  const owner = {};
  registry.retain('asset:stable-key', owner, { role: 'current-sector', sectorId: 'helios' });
  assert.throws(() => register(registry, 'asset:stable-key', [second]), /live generation/i);
  assert.equal(first.disposals(), 0);
  assert.equal(second.disposals(), 0, 'rejected decode is not converted into a protected leaked resource');
  registry.releaseOwner(owner, 'done');
  assert.equal(first.disposals(), 1);
});

test('queued and in-flight requests cancel before decode or reject residency after departure', () => {
  const registry = createAssetResidencyRegistry();
  const beforeOwner = {};
  const before = registry.beginRequest('asset:queued', beforeOwner, { role: 'queued-job' });
  registry.releaseOwner(beforeOwner, 'boundary-removed');
  assert.equal(before.shouldDecode(), false, 'departure before admission cancels decode');

  const duringOwner = {};
  const during = registry.beginRequest('asset:decoding', duringOwner, { role: 'queued-job' });
  assert.equal(during.shouldDecode(), true);
  const decoded = gpuResource('decoded-during-race', 64);
  protectSharedGpuResource(decoded.resource);
  register(registry, 'asset:decoding', [decoded]);
  registry.releaseOwner(duringOwner, 'boundary-removed-during-decode');
  assert.equal(during.commit(), false, 'a departed owner cannot acquire the completed decode');
  assert.equal(decoded.disposals(), 1, 'orphaned decode is reclaimed immediately');
  assert.equal(registry.diagnostics().pendingRequests, 0);
});

test('release-before-first-retain is a durable owner tombstone', () => {
  const registry = createAssetResidencyRegistry();
  const departedBoundary = {};
  assert.equal(registry.releaseOwner(departedBoundary, 'detached-before-canonical-load'), 0);

  const decoded = gpuResource('late-canonical-result', 64);
  register(registry, 'asset:late', [decoded]);
  assert.equal(registry.retain('asset:late', departedBoundary, { role: 'preview' }), false,
    'the same detached owner object must never be resurrected after an await');
  assert.equal(registry.isOwnerReleased(departedBoundary), true);
});

// NXI-231: a final consumer release retires the parent generation exactly once — repeated
// notifications are no-ops, never a double-dispose or refcount underflow — and a later
// generation of the same key plus a fresh owner is a real, working reacquisition.
test('repeated final releases retire the generation once and a fresh owner reacquires', () => {
  const registry = createAssetResidencyRegistry();
  const first = gpuResource('retired-generation', 32);
  register(registry, 'asset:repeat', [first]);
  const owner = {};
  assert.equal(registry.retain('asset:repeat', owner, { role: 'preview' }), true);

  assert.equal(registry.releaseOwner(owner, 'final-consumer-release'), 1);
  assert.equal(first.disposals(), 1, 'the unowned generation disposes its resource once');
  assert.equal(registry.releaseOwner(owner, 'duplicate-notification'), 0,
    'a repeated release notification is a no-op, not a second dispose');
  assert.equal(registry.release('asset:repeat', owner, 'late-keyed-release'), false,
    'a keyed release of the same departed owner cannot underflow the refcount');
  assert.equal(first.disposals(), 1);

  const second = gpuResource('reacquired-generation', 32);
  register(registry, 'asset:repeat', [second]);
  const freshOwner = {};
  assert.equal(registry.retain('asset:repeat', freshOwner, { role: 'preview' }), true,
    'a real reacquisition retains the new generation under a new owner');
  registry.releaseOwner(freshOwner, 'preview-closed');
  assert.equal(second.disposals(), 1);
});

test('bootstrap ownership hands off atomically only after every boot asset has a live owner', () => {
  const registry = createAssetResidencyRegistry();
  const bootstrap = {};
  const player = {};
  const hub = {};
  const kestrel = gpuResource('bootstrap-kestrel', 32);
  const station = gpuResource('bootstrap-hub', 32);
  register(registry, 'boot:kestrel', [kestrel]);
  register(registry, 'boot:hub', [station]);
  registry.retain('boot:kestrel', bootstrap, { role: 'bootstrap', sectorId: 'helios' });
  registry.retain('boot:hub', bootstrap, { role: 'bootstrap', sectorId: 'helios' });

  registry.retain('boot:kestrel', player, { role: 'player', sectorId: 'helios' });
  assert.equal(registry.handoffOwnerWhenCovered(bootstrap), false,
    'bootstrap remains until the critical hub is covered too');
  registry.retain('boot:hub', hub, { role: 'current-sector', sectorId: 'helios' });
  assert.equal(registry.handoffOwnerWhenCovered(bootstrap), true);

  registry.rotateSector('helios');
  registry.prepareSectorExit('helios');
  registry.releaseOwner(hub, 'sector-left');
  registry.rotateSector('next');
  registry.prepareSectorExit('next');
  registry.rotateSector('beyond-warm');
  assert.equal(registry.has('boot:kestrel'), true, 'the player owner survives sector rotation');
  assert.equal(registry.has('boot:hub'), false, 'the old hub leaves after one warm sector');
  assert.equal(station.disposals(), 1);
  assert.equal(kestrel.disposals(), 0);
});

test('same-sector save restore keeps one decoded generation until rebuilt boundaries cover it', () => {
  const registry = createAssetResidencyRegistry();
  const playerAsset = gpuResource('player-generation', 96 * 1024 * 1024);
  const hubAsset = gpuResource('hub-generation', 32 * 1024 * 1024);
  register(registry, 'helios:player', [playerAsset]);
  register(registry, 'helios:hub', [hubAsset]);
  registry.rotateSector('helios');

  const oldPlayer = {};
  const oldHub = {};
  registry.retain('helios:player', oldPlayer, { role: 'player', sectorId: 'helios' });
  registry.retain('helios:hub', oldHub, { role: 'current-sector', sectorId: 'helios' });

  registry.prepareSectorExit('helios', { includePlayer: true });
  registry.releaseOwner(oldPlayer, 'save-restore');
  registry.releaseOwner(oldHub, 'save-restore');
  registry.rotateSector('helios');
  assert.equal(playerAsset.disposals(), 0);
  assert.equal(hubAsset.disposals(), 0);
  assert.equal(registry.canonicalDiagnostics().residentAssets, 2);

  const newPlayer = {};
  const newHub = {};
  registry.retain('helios:player', newPlayer, { role: 'player', sectorId: 'helios' });
  assert.equal(registry.canonicalDiagnostics().warmSectorId, 'helios',
    'the warm hold stays until every restored boundary covers its asset');
  registry.retain('helios:hub', newHub, { role: 'current-sector', sectorId: 'helios' });
  const restored = registry.canonicalDiagnostics();
  assert.equal(restored.warmSectorId, null);
  assert.equal(restored.ownerCount, 2, 'only rebuilt live boundaries remain after atomic handoff');
  assert.equal(restored.residentBytes, 128 * 1024 * 1024);
  assert.ok(restored.assets.every((asset) => asset.refCount === 1));

  registry.releaseOwner(newPlayer, 'done');
  registry.releaseOwner(newHub, 'done');
  assert.equal(playerAsset.disposals(), 1);
  assert.equal(hubAsset.disposals(), 1);
});

test('explicit preview leases plateau across root cycles and release to zero', async () => {
  const assetLoader = await import('../src/render/assetLoader.js');
  assert.equal(typeof assetLoader.createAuthoredAssetLease, 'function');
  assert.equal(typeof assetLoader.retainAuthoredAsset, 'function',
    'one retain call is the authored-asset entry point; a preview lease has no second retain path');
  assert.equal(typeof assetLoader.ASSET_RETAIN_ROLE?.PREVIEW, 'string',
    'retain roles are a frozen enum');
  const renderer = {};
  const registry = createAssetResidencyRegistry();
  let priorLease = null;

  for (let index = 0; index < 12; index++) {
    if (priorLease) priorLease.release('preview-root-replaced');
    const resource = gpuResource(`preview-${index}`, 8 * 1024 * 1024);
    register(registry, `preview:${index}`, [resource]);
    const lease = assetLoader.createAuthoredAssetLease(renderer, {
      registry,
      role: assetLoader.ASSET_RETAIN_ROLE.PREVIEW,
      ownerId: `preview-root-${index}`,
    });
    assert.equal(assetLoader.retainAuthoredAsset(renderer, `preview:${index}`, lease.owner, {
      residency: registry,
      role: assetLoader.ASSET_RETAIN_ROLE.PREVIEW,
    }), true);
    priorLease = lease;
    const snapshot = registry.canonicalDiagnostics();
    assert.equal(snapshot.ownerCount, 1);
    assert.ok(snapshot.residentBytes <= 8 * 1024 * 1024);
  }

  priorLease.release('preview-closed');
  const final = registry.canonicalDiagnostics();
  assert.equal(final.ownerCount, 0);
  assert.equal(final.residentResources, 0);
  assert.equal(final.residentBytes, 0);
});

test('cache-only render-package owners are reclaimed without double disposal', () => {
  const registry = createAssetResidencyRegistry();
  const packageResource = gpuResource('cache-only-package', 64);
  protectSharedGpuResource(packageResource.resource);
  register(registry, 'render-package:cache-only', [packageResource]);
  const cacheOwner = {};
  registry.retain('render-package:cache-only', cacheOwner, { role: 'render-package-cache' });

  const first = registry.releaseUnreferencedCacheOwners('test-cache-only');
  assert.deepEqual(first.evicted, ['render-package:cache-only']);
  assert.equal(first.releasedOwners, 1);
  assert.equal(packageResource.disposals(), 1);
  assert.equal(registry.canonicalDiagnostics().residentAssets, 0);

  const second = registry.releaseUnreferencedCacheOwners('test-cache-only-repeat');
  assert.deepEqual(second.evicted, []);
  assert.equal(packageResource.disposals(), 1, 'repeated cleanup cannot double-dispose a released package');
});

test('mixed render-package cache and presentation owners stay pinned until the presentation owner leaves', () => {
  const registry = createAssetResidencyRegistry();
  const packageResource = gpuResource('mixed-package', 64);
  protectSharedGpuResource(packageResource.resource);
  register(registry, 'render-package:mixed', [packageResource]);
  const cacheOwner = {};
  const liveOwner = {};
  registry.retain('render-package:mixed', cacheOwner, { role: 'render-package-cache' });
  registry.retain('render-package:mixed', liveOwner, { role: 'sector-prewarm', sectorId: 'helios' });

  const held = registry.releaseUnreferencedCacheOwners('test-mixed');
  assert.deepEqual(held.evicted, []);
  assert.equal(registry.canonicalDiagnostics().residentAssets, 1);
  assert.equal(packageResource.disposals(), 0);

  registry.releaseOwner(liveOwner, 'test-live-owner-departed');
  const released = registry.releaseUnreferencedCacheOwners('test-mixed-after-live');
  assert.deepEqual(released.evicted, ['render-package:mixed']);
  assert.equal(packageResource.disposals(), 1);
});

test('active render-package cache requests block cache-only cleanup until the request finishes', () => {
  const registry = createAssetResidencyRegistry();
  const packageResource = gpuResource('pending-package', 64);
  protectSharedGpuResource(packageResource.resource);
  register(registry, 'render-package:pending', [packageResource]);
  const cacheOwner = {};
  registry.retain('render-package:pending', cacheOwner, { role: 'render-package-cache' });
  const request = registry.beginRequest('render-package:pending', cacheOwner, { role: 'render-package-cache' });

  const held = registry.releaseUnreferencedCacheOwners('test-pending');
  assert.deepEqual(held.evicted, []);
  assert.equal(packageResource.disposals(), 0);
  request.cancel('test-pending-finished');
  const released = registry.releaseUnreferencedCacheOwners('test-pending-after-finish');
  assert.deepEqual(released.evicted, ['render-package:pending']);
  assert.equal(packageResource.disposals(), 1);
});

test('one departed waiter cannot evict a shared decode before a surviving waiter commits', () => {
  const registry = createAssetResidencyRegistry();
  const departedOwner = {};
  const survivingOwner = {};
  const departed = registry.beginRequest('asset:shared-race', departedOwner, { role: 'queued-job' });
  const surviving = registry.beginRequest('asset:shared-race', survivingOwner, { role: 'queued-job' });
  const decoded = gpuResource('shared-race-resource', 64);
  protectSharedGpuResource(decoded.resource);
  register(registry, 'asset:shared-race', [decoded]);

  registry.releaseOwner(departedOwner, 'departed-after-shared-decode');
  assert.equal(departed.shouldDecode(), false);
  assert.equal(decoded.disposals(), 0, 'the surviving waiter still owns admission to the decoded result');
  assert.equal(surviving.commit(), true);
  assert.equal(registry.diagnostics().residentAssets, 1);
  registry.releaseOwner(survivingOwner, 'done');
  assert.equal(decoded.disposals(), 1);
});

test('context loss never calls an old-context disposer and later generations dispose normally', () => {
  const registry = createAssetResidencyRegistry();
  const stale = gpuResource('old-context', 64);
  protectSharedGpuResource(stale.resource);
  register(registry, 'asset:old', [stale]);
  const owner = {};
  registry.retain('asset:old', owner, { sectorId: 'helios' });
  registry.handleContextLost();
  registry.releaseOwner(owner, 'removed-while-context-lost');
  assert.equal(stale.disposals(), 0, 'old-context resource is logically evicted without GL disposal');
  registry.handleContextRestored();

  const fresh = gpuResource('restored-context', 64);
  protectSharedGpuResource(fresh.resource);
  register(registry, 'asset:fresh', [fresh]);
  const freshOwner = {};
  registry.retain('asset:fresh', freshOwner, { sectorId: 'helios' });
  registry.releaseOwner(freshOwner, 'done');
  assert.equal(fresh.disposals(), 1);
  const diagnostics = registry.diagnostics();
  assert.equal(diagnostics.contextGeneration, 1);
  assert.equal(diagnostics.contextLost, false);
});

test('canonical diagnostics ignore clocks and insertion order, dedupe backing stores, and stay bounded', () => {
  const sharedBacking = new ArrayBuffer(1024);
  const makeGeometry = (label, offset) => ({
    label,
    userData: {},
    attributes: { position: { array: new Float32Array(sharedBacking, offset, 64) } },
    dispose() {},
  });
  const build = (reverse, clock) => {
    const registry = createAssetResidencyRegistry({ now: () => clock, maxEvents: 40 });
    const rows = reverse
      ? [['asset:b', makeGeometry('b', 256)], ['asset:a', makeGeometry('a', 0)]]
      : [['asset:a', makeGeometry('a', 0)], ['asset:b', makeGeometry('b', 256)]];
    for (const [key, resource] of rows) {
      registry.registerAsset(key, [resource]);
      registry.retain(key, { key }, { role: 'preview', sectorId: 'helios' });
    }
    for (let index = 0; index < 80; index++) {
      const requestOwner = {};
      const request = registry.beginRequest(`miss:${index}`, requestOwner, { role: 'probe' });
      request.cancel('probe-complete');
    }
    assert.ok(registry.diagnostics().events.length <= 40, 'event history obeys its hard cap');
    assert.deepEqual(registry.diagnostics({ includeEvents: false }).events, []);
    return registry.canonicalDiagnostics();
  };

  const first = build(false, 10);
  const second = build(true, 999999);
  assert.equal(first.residentBytes, 2 * 64 * Float32Array.BYTES_PER_ELEMENT,
    'distinct BufferAttributes upload distinct view ranges even when they share one ArrayBuffer');
  assert.deepEqual(first, second, 'canonical summaries are independent of insertion order and wall clock');
});

test('thirty-sector traversal plateaus at current plus one warm generation', () => {
  let now = 0;
  const evictionEvents = [];
  const registry = createAssetResidencyRegistry({
    now: () => now,
    onEvent: (event) => { if (event.type === 'asset-evicted') evictionEvents.push(event); },
  });
  let previousOwners = [];
  const samples = [];

  for (let sectorIndex = 0; sectorIndex < 30; sectorIndex++) {
    const sectorId = `sector-${sectorIndex}`;
    registry.rotateSector(sectorId);
    for (const owner of previousOwners) registry.releaseOwner(owner, 'sector-departed');
    const currentOwners = [];
    for (let assetIndex = 0; assetIndex < 4; assetIndex++) {
      const key = `${sectorId}:asset-${assetIndex}`;
      const resource = gpuResource(key, 8 * 1024 * 1024);
      protectSharedGpuResource(resource.resource);
      register(registry, key, [resource]);
      const owner = { sectorId, assetIndex };
      registry.retain(key, owner, { role: assetIndex === 0 ? 'player-visible' : 'current-sector', sectorId });
      currentOwners.push(owner);
    }
    previousOwners = currentOwners;
    now += 100;
    samples.push(registry.diagnostics().residentBytes);
  }

  const plateau = samples.slice(3);
  const drift = Math.max(...plateau) - Math.min(...plateau);
  const baseline = plateau[0];
  assert.ok(drift <= 128 * 1024 * 1024 || drift <= baseline * 0.10,
    `resident drift ${drift} must remain within 128MB or 10%`);
  assert.ok(Math.max(...plateau) <= 64 * 1024 * 1024,
    'only four current and four previous 8MB resources remain resident');
  assert.ok(evictionEvents.length >= 28 * 4);
  assert.ok(evictionEvents.every((event) => event.ageMs <= 2000),
    'evicted resource counts return inside the two-second acceptance window');
});

test('byte budget reclaims oldest-idle soft-held packages past the cap while hot entries stay warm', () => {
  let clock = 0;
  const registry = createAssetResidencyRegistry({ now: () => clock });
  const ownerFor = (tag) => ({ tag });
  const fixtures = [];
  // Three cache-only packages registered at increasing ages; all strictly under the idle gate
  // (each is <30s old at sweep time) so only byte pressure can reclaim them.
  for (const [index, key] of ['render-package:oldest', 'render-package:middle', 'render-package:newest'].entries()) {
    const fixture = gpuResource(key, 64);
    protectSharedGpuResource(fixture.resource);
    fixtures.push(fixture);
    clock = index * 1000;
    register(registry, key, [fixture]);
    registry.retain(key, ownerFor(key), { role: 'render-package-cache' });
  }
  clock = 2500;
  const held = registry.releaseUnreferencedCacheOwners('in-sector-cache-decay', { minAgeMs: 30_000 });
  assert.deepEqual(held.evicted, [], 'entries younger than the idle gate stay warm without pressure');

  const swept = registry.releaseUnreferencedCacheOwners('in-sector-cache-decay', {
    minAgeMs: 30_000,
    maxCacheOnlyBytes: 128,
  });
  assert.deepEqual(swept.evicted, ['render-package:oldest'],
    'byte pressure evicts oldest-idle first and stops once under budget');
  assert.equal(fixtures[0].disposals(), 1);
  assert.equal(fixtures[1].disposals(), 0);
  assert.equal(fixtures[2].disposals(), 0);
  assert.equal(registry.canonicalDiagnostics().residentAssets, 2);
});

test('runtime-cache session pins stay warm under the idle gate but release under byte pressure', () => {
  let clock = 0;
  const registry = createAssetResidencyRegistry({ now: () => clock });
  const runtimeOwner = { type: 'authored-runtime-cache' };
  const stage = gpuResource('stage-prop', 128);
  protectSharedGpuResource(stage.resource);
  register(registry, 'place:dock-interior', [stage]);
  registry.retain('place:dock-interior', runtimeOwner, { role: 'runtime-cache' });

  clock = 120_000;
  const idle = registry.releaseUnreferencedCacheOwners('in-sector-cache-decay', { minAgeMs: 30_000 });
  assert.deepEqual(idle.evicted, [], 'a runtime-cache pin alone never meets the idle cache-only gate');
  assert.equal(stage.disposals(), 0);

  const pressured = registry.releaseUnreferencedCacheOwners('in-sector-cache-decay', {
    minAgeMs: 30_000,
    maxCacheOnlyBytes: 64,
  });
  assert.deepEqual(pressured.evicted, ['place:dock-interior'],
    'byte pressure treats a runtime-cache-only entry as a soft lease and reclaims it');
  assert.equal(stage.disposals(), 1);
});

test('byte pressure never evicts an entry while a live presentation owner still holds it', () => {
  const registry = createAssetResidencyRegistry();
  const hull = gpuResource('traffic-hull', 256);
  protectSharedGpuResource(hull.resource);
  register(registry, 'render-package:live-hull', [hull]);
  registry.retain('render-package:live-hull', {}, { role: 'render-package-cache' });
  registry.retain('render-package:live-hull', { boundary: true }, { role: 'current-sector' });

  const swept = registry.releaseUnreferencedCacheOwners('in-sector-cache-decay', {
    minAgeMs: 0,
    maxCacheOnlyBytes: 1,
  });
  assert.deepEqual(swept.evicted, [], 'mixed live-boundary entries are never budget candidates');
  assert.equal(hull.disposals(), 0);
});

test('inline package-cache cap evicts oldest strict cache-only entry at release, no sweep needed', () => {
  let clock = 0;
  const registry = createAssetResidencyRegistry({ now: () => clock, maxPackageCacheOnlyBytes: 128 });
  const fixtures = [];
  const cacheOwners = [];
  const liveOwners = [];
  for (const [index, key] of ['pkg:a', 'pkg:b', 'pkg:c'].entries()) {
    const fixture = gpuResource(key, 64);
    protectSharedGpuResource(fixture.resource);
    fixtures.push(fixture);
    clock = index * 1000;
    register(registry, key, [fixture]);
    const cacheOwner = { tag: `cache-${index}` };
    const liveOwner = { tag: `live-${index}` };
    cacheOwners.push(cacheOwner);
    liveOwners.push(liveOwner);
    registry.retain(key, cacheOwner, { role: 'render-package-cache' });
    registry.retain(key, liveOwner, { role: 'current-sector' });
  }

  clock = 5000;
  registry.releaseOwner(liveOwners[0], 'boundary-departed');
  registry.release('pkg:b', liveOwners[1], 'boundary-departed');
  assert.equal(registry.canonicalDiagnostics().residentAssets, 3,
    'two released packages stay warm while strict cache-only bytes fit the cap');
  assert.equal(fixtures[0].disposals(), 0);
  assert.equal(fixtures[1].disposals(), 0);

  registry.releaseOwner(liveOwners[2], 'boundary-departed');
  assert.equal(fixtures[0].disposals(), 1,
    'the third release pushes strict cache-only over the cap and evicts oldest-idle inline');
  assert.equal(fixtures[1].disposals(), 0);
  assert.equal(fixtures[2].disposals(), 0);
  const diag = registry.canonicalDiagnostics();
  assert.equal(diag.residentAssets, 2);
  assert.equal(diag.packageCacheOnlyBytes, 128);
  assert.equal(diag.cacheSweepCount, 0, 'inline enforcement never ran the periodic sweep');
});

test('inline tier-A cap leaves decode-cache and mixed entries to the soft tier', () => {
  // Tier A caps only strict render-package-cache residency. A decode-cache-only entry and a
  // runtime-cache+package-cache mix are soft but never strict, so a zero-effective tier-A cap
  // cannot touch them; the default 64 MiB tier-B cap is nowhere near reached either.
  const registry = createAssetResidencyRegistry({ maxPackageCacheOnlyBytes: 1 });
  const decodeFixture = gpuResource('decode-lease', 512);
  const mixedFixture = gpuResource('mixed-lease', 512);
  protectSharedGpuResource(decodeFixture.resource);
  protectSharedGpuResource(mixedFixture.resource);
  register(registry, 'decode:a', [decodeFixture]);
  register(registry, 'mixed:b', [mixedFixture]);
  registry.retain('decode:a', {}, { role: 'decode-cache' });
  // runtime-cache first: a package-cache retain on top keeps the entry mixed-soft, never strict.
  registry.retain('mixed:b', {}, { role: 'runtime-cache' });
  registry.retain('mixed:b', {}, { role: 'render-package-cache' });
  const liveOwner = { tag: 'mixed-live' };
  registry.retain('mixed:b', liveOwner, { role: 'current-sector' });

  registry.releaseOwner(liveOwner, 'boundary-departed');

  assert.equal(registry.canonicalDiagnostics().residentAssets, 2,
    'decode-cache-only and mixed soft entries are not strict package-cache candidates');
  assert.equal(decodeFixture.disposals(), 0);
  assert.equal(mixedFixture.disposals(), 0);
});

test('inline tier-B cap reclaims oldest runtime-cache session pins past the soft budget', () => {
  let clock = 0;
  const registry = createAssetResidencyRegistry({ now: () => clock, maxSoftResidentBytes: 128 });
  const fixtures = [];
  const registerStage = (key) => {
    const fixture = gpuResource(key, 64);
    protectSharedGpuResource(fixture.resource);
    fixtures.push(fixture);
    register(registry, key, [fixture]);
  };
  // Scopeless session pins admit via retain — each admission runs the tier-B scan.
  registerStage('stage:a');
  registry.retain('stage:a', {}, { role: 'runtime-cache' });
  clock = 4000;
  registerStage('stage:b');
  registry.retain('stage:b', {}, { role: 'runtime-cache' });
  assert.equal(registry.canonicalDiagnostics().residentAssets, 2,
    'session pins stay resident while the soft tier fits the cap');
  clock = 8000;
  registerStage('stage:c');
  registry.retain('stage:c', {}, { role: 'runtime-cache' });
  assert.equal(fixtures[0].disposals(), 1,
    'the pin that pushes the soft tier over its cap evicts oldest-admitted inline');
  assert.equal(fixtures[1].disposals(), 0);
  assert.equal(fixtures[2].disposals(), 0);
  assert.equal(registry.canonicalDiagnostics().softResidentBytes, 128);
});

test('a drain sees only live pending requests without walking the asset ledger', () => {
  const registry = createAssetResidencyRegistry();
  const first = registry.beginRequest('first', {}, { role: 'preview' });
  const second = registry.beginRequest('second', {});
  assert.equal(registry.pendingRequestCount, 2);
  assert.equal(registry.oldestPendingRequest().role, 'preview');
  first.cancel();
  assert.equal(registry.oldestPendingRequest().key, 'second');
  second.commit();
  assert.equal(registry.pendingRequestCount, 0);
  assert.equal(registry.oldestPendingRequest(), null);
});
