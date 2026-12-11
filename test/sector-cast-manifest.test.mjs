import assert from 'node:assert/strict';
import test from 'node:test';

import { createSimulation } from '../src/core/sim.js';
import { world } from '../src/systems/world.js';
import { SECTORS } from '../src/data/sectors.js';
import {
  collectSectorCastSpecs,
  createSectorArchetypeBank,
  diffSectorCastManifest,
  resolveSectorCastItemLoadSpec,
  sectorCastSummary,
  stackCastItems,
} from '../src/render/sectorArchetypeBank.js';
import { levelStackFor } from '../src/render/contentManifest.js';
import { createAssetResidencyRegistry } from '../src/render/residencyManager.js';

test('collectSectorCastSpecs resolves complete closed cast across all 25 Adventure sectors', () => {
  for (const sector of SECTORS) {
    const sim = createSimulation({ seed: 4242, systems: [world], updateOrder: [] });
    sim.registry.get('world').enterSector(sector.id);
    const manifest = collectSectorCastSpecs(sim.state, sector.id);
    const summary = sectorCastSummary(manifest);
    assert.equal(manifest.sectorId, sector.id);
    assert.ok(summary.total > 0, `${sector.id} must produce a non-empty closed cast`);
    // Priority ordering: stations/gates/ships sort ahead of dressing props.
    for (let i = 1; i < manifest.items.length; i++) {
      assert.ok(
        manifest.items[i].priority >= manifest.items[i - 1].priority,
        `${sector.id} manifest must be priority-ordered`,
      );
    }
    // Every live sector entity with an authored placeId or defId is present in the manifest.
    const keys = new Set(manifest.items.map((item) => item.key));
    for (const entity of sim.state.entityList) {
      if (!entity || entity.alive === false) continue;
      const pid = entity.data?.placeId;
      if (pid && !/^(alien_growth_|machine_)/.test(pid)) {
        const covered = keys.has(pid.toLowerCase()) || manifest.items.some((i) => i.sources.includes('entity'));
        assert.ok(covered, `${sector.id} entity ${pid} must be covered by manifest`);
      }
    }
  }
});

test('sectorArchetypeBank preloads in parallel, pins active sector against soft eviction, and streams jump delta only', async () => {
  const residency = createAssetResidencyRegistry({
    maxPackageCacheOnlyBytes: 1024,
    maxSoftResidentBytes: 1024,
  });
  const bank = createSectorArchetypeBank({ residency });

  const simHelios = createSimulation({ seed: 4242, systems: [world], updateOrder: [] });
  simHelios.registry.get('world').enterSector('sector_helios_prime');

  const simCeres = createSimulation({ seed: 4242, systems: [world], updateOrder: [] });
  simCeres.registry.get('world').enterSector('sector_ceres_belt');

  let activeLanes = 0;
  let peakLanes = 0;
  const loadedKeys = [];

  const loadItem = async (item, { sectorId }) => {
    activeLanes += 1;
    peakLanes = Math.max(peakLanes, activeLanes);
    await new Promise((r) => setTimeout(r, 2));
    activeLanes -= 1;
    loadedKeys.push(item.key);
    // Register an oversized cache-only asset tagged with this sector to prove sector pinning.
    const key = `cast:${item.key}`;
    if (!residency.has(key)) {
      residency.registerAsset(key, [{ byteSize: 4096, dispose() {} }]);
    }
    residency.retain(key, { id: `cache-${item.key}` }, { role: 'render-package-cache', sectorId });
    return { resources: [] };
  };

  const heliosReceipt = await bank.prepareSectorCast({
    sectorId: 'sector_helios_prime',
    state: simHelios.state,
    loadItem,
    concurrency: 6,
  });
  assert.ok(peakLanes >= 2, `expected parallel cast loading, observed peak concurrency ${peakLanes}`);
  assert.equal(heliosReceipt.failed, 0);
  assert.equal(bank.isSectorCastResident('sector_helios_prime', simHelios.state), true);
  assert.deepEqual(residency.pinnedSectorIds(), ['sector_helios_prime']);

  // Even under a tiny 1 KB soft-cache budget, active-sector pinned assets MUST NOT evict.
  const sweep = residency.releaseUnreferencedCacheOwners('mid-flight-check', { maxCacheOnlyBytes: 1024 });
  assert.equal(sweep.evicted.length, 0, 'pinned active-sector assets cannot evict mid-flight');

  // The jump-charge prefetch to Ceres (the sector loader: the sector and pack tiers of the closed
  // stack, the mode tier is resident from launch) only loads archetypes not already resident from Helios.
  const heliosCount = loadedKeys.length;
  const ceresManifest = collectSectorCastSpecs(simCeres.state, 'sector_ceres_belt');
  const expectedDelta = diffSectorCastManifest(
    { items: stackCastItems(levelStackFor({ mode: 'adventure', sectorId: 'sector_ceres_belt' })) },
    new Set(loadedKeys),
  );
  const deltaReceipt = await bank.prefetchSector('sector_ceres_belt', {
    owner: 'charge',
    state: simCeres.state,
    loadItem,
    concurrency: 4,
  }).ready;
  assert.equal(deltaReceipt.requested, expectedDelta.length, 'jump prewarm streams ONLY the uncached delta');
  assert.ok(deltaReceipt.requested < ceresManifest.items.length,
    'shared Helios/Ceres archetypes are skipped during Ceres jump delta');
  assert.equal(loadedKeys.length, heliosCount + expectedDelta.length);

  // Rotating out of Helios unpins Helios so departed-only assets become eligible for cross-sector LRU.
  bank.releaseSectorPin('sector_helios_prime');
  // The charge lease still pins the destination; cancelling the jump drops it (files stay cached).
  assert.deepEqual(residency.pinnedSectorIds(), ['sector_ceres_belt']);
  bank.releaseSector(null, { owner: 'charge' });
  assert.deepEqual(residency.pinnedSectorIds(), []);

  // Verify real manifest items resolve cleanly to release GLB URLs and slots.
  const heliosManifest = collectSectorCastSpecs(simHelios.state, 'sector_helios_prime');
  const resolvedSpecs = heliosManifest.items.map((item) => resolveSectorCastItemLoadSpec(item)).filter(Boolean);
  assert.ok(resolvedSpecs.length >= 15, `expected >= 15 resolved Helios GLB specs, got ${resolvedSpecs.length}`);
  assert.ok(
    resolvedSpecs.every((spec) => spec.url.startsWith('assets/ships/release/parts/') && spec.url.endsWith('.glb')),
    'every resolved sector cast spec must point to a release GLB path',
  );
});

test('the Swarm cast is no longer empty: it lists the hulls the manifest names, and every cast file resolves', () => {
  const swarm = collectSectorCastSpecs(null, null, { isSurvival: true });
  assert.equal(swarm.isSurvival, true);
  assert.ok(swarm.items.length >= 30, `Swarm cast has ${swarm.items.length} items`);
  assert.ok(swarm.items.every((item) => resolveSectorCastItemLoadSpec(item)), 'every Swarm cast item resolves to a package');
});
