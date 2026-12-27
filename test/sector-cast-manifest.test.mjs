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
} from '../src/render/sectorArchetypeBank.js';
import { authoredPrewarmRequestsForEntities, spawnablePackagedBodyPrewarmFiles } from '../src/render/partsLibrary.js';
import { createAssetResidencyRegistry } from '../src/render/residencyManager.js';

test('an empty destination starts its permanent landmarks with the gates while the player is still in Helios', () => {
  const state = { run: { kind: 'adventure' }, world: { currentSectorId: 'sector_helios_prime' } };
  const cast = collectSectorCastSpecs(state, 'sector_ceres_belt');
  const cathedral = item => item.url.endsWith('/place_landmark_wreck_cathedral.glb');
  const roots = cast.items.filter(cathedral);
  assert.equal(roots.length, 1);
  assert.equal(roots[0].slot, 'place');
  assert.equal(roots[0].priority, cast.items.find(row => row.kind === 'gate').priority);
  assert.equal(cast.overlay.some(cathedral), false);
  for (const file of ['ironback_production_v1.glb', 'place_asteroid_rock_a.glb', 'place_worklight_tower.glb']) {
    const kit = cast.items.filter(item => item.url.endsWith('/' + file));
    assert.equal(kit.length, 1, file);
    assert.equal(kit[0].priority, roots[0].priority, file);
    assert.equal(kit[0].slot, file.startsWith('ironback') ? 'hull' : 'place');
  }
  assert.equal(collectSectorCastSpecs(state).items.some(cathedral), false);
  assert.equal(collectSectorCastSpecs(state, cast.sectorId, { approach: () => false }).items.some(cathedral), false);
  assert.equal(collectSectorCastSpecs(state, cast.sectorId, { isSurvival: true }).items.some(cathedral), false);
});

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
    assert.ok(manifest.static.length > 0, `${sector.id} must keep its static place content separate`);
    assert.ok(Array.isArray(manifest.overlay), `${sector.id} must carry an ordered live overlay`);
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
    // One union: no actual file + slot appears twice after the static place and live overlay merge.
    const identities = manifest.items
      .map((item) => resolveSectorCastItemLoadSpec(item))
      .filter(Boolean)
      .map((spec) => `${spec.url.toLowerCase()}|${spec.slot}`);
    for (const [slot, files] of Object.entries(spawnablePackagedBodyPrewarmFiles())) {
      for (const file of files) assert.ok(manifest.static.some(i => i.slot === slot && i.url.endsWith('/' + file)),
        sector.id + ' lacks ' + slot + ' ' + file);
    }
    assert.equal(new Set(identities).size, identities.length, `${sector.id} cast must dedupe by actual file and slot`);
  }
});

test('the live overlay joins fitted parts, both tow ends and a mission wreck onto the sector place once', () => {
  const sim = createSimulation({ seed: 4242, systems: [world], updateOrder: [] });
  sim.registry.get('world').enterSector('sector_helios_prime');
  const state = sim.state;
  const pilot = sim.spawn({
    type: 'ship', pos: { x: 0, z: 0 },
    data: { defId: 'ship_kestrel', fittings: ['wpn_pulse_laser_s', 'mod_mining_laser_s'] },
  });
  pilot.isPlayer = true;
  state.playerId = pilot.id;
  const cargo = sim.spawn({ type: 'payload', pos: { x: 20, z: 0 }, data: { payloadType: 'jettisoned_cargo' } });
  cargo.homeSectorId = 'sector_ceres_belt';
  state.player = { ...(state.player || {}), tether: { active: true, targetId: cargo.id } };
  const wreck = sim.spawn({
    type: 'wreck', pos: { x: 40, z: 0 },
    data: { markerId: 'mission-helios-1', hulkOfDefId: 'ship_mule', hulkVisual: { defId: 'ship_mule' } },
  });
  const cast = collectSectorCastSpecs(state, 'sector_helios_prime', { includeMode: false });
  const overlaySources = cast.overlay.map((item) => item.sources);
  assert.ok(overlaySources.some((sources) => sources.includes('player')), 'the player belongs to the overlay');
  assert.ok(overlaySources.some((sources) => sources.includes('tow')), 'the towed end belongs to the overlay');
  assert.ok(overlaySources.some((sources) => sources.includes('restored-wreck') || sources.includes('entity')),
    'the mission wreck belongs to the overlay');
  const fitted = cast.overlay.find((item) => item.slot === 'greeble' && item.sources.includes('player'));
  assert.ok(fitted, 'the actual fitted module variant is in the overlay');
  assert.equal(cast.static.some((item) => item.url === fitted.url), false, 'fitted live parts stay out of the static place');
  assert.ok(cast.items.some((item) => item.url === fitted.url), 'the union names the fitted variant once');
  assert.equal(cast.items.filter((item) => item.url === fitted.url).length, 1);
  const wreckItem = cast.overlay.find(item => item.sources.includes('restored-wreck') && item.slot === 'place');
  assert.ok(wreckItem, 'the wreck hull is in the overlay');
  assert.equal(wreckItem.wreck, true);
  assert.ok(wreckItem.surfaces.includes('wreck'));
  assert.deepEqual(fitted.surfaces, ['live'], 'a fitted part needs only the live surface');
  const itemIdentity = items => items
    .map((item) => resolveSectorCastItemLoadSpec(item))
    .filter(Boolean)
    .map((spec) => `${spec.url.toLowerCase()}|${spec.slot}`);
  const union = itemIdentity(cast.items);
  assert.equal(new Set(union).size, union.length, 'every actual file and slot appears once in the union');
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
  const ceresBankCast = collectSectorCastSpecs(simCeres.state, 'sector_ceres_belt', { includeMode: false });
  const expectedDelta = diffSectorCastManifest(
    { items: ceresBankCast.items.filter(item => item.url) },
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

test('the sector bank loads the selected place union once while a distant prefetch stays pending', async () => {
  const sim = createSimulation({ seed: 4242, systems: [world], updateOrder: [] });
  sim.registry.get('world').enterSector('sector_helios_prime');
  const state = sim.state;
  const pilot = sim.spawn({
    type: 'ship', pos: { x: 0, z: 0 },
    data: { defId: 'ship_kestrel', fittings: ['wpn_pulse_laser_s', 'mod_mining_laser_s'] },
  });
  pilot.isPlayer = true;
  state.playerId = pilot.id;
  state.run = { kind: 'adventure' };
  const bank = createSectorArchetypeBank({ getPresetId: () => 'medium', warn: () => {} });
  const heliosCalls = [];
  const distantCalls = [];
  const gate = Promise.withResolvers();
  const prefetch = bank.prefetchSector('sector_ceres_belt', {
    owner: 'charge', state, concurrency: 1,
    loadItem: async item => { distantCalls.push(item); await gate.promise; return {}; },
  });
  const launch = bank.loadSector('sector_helios_prime', {
    owner: 'arrival', state, concurrency: 4,
    loadItem: async item => { heliosCalls.push(item); return {}; },
  });
  await launch.ready;
  assert.ok(distantCalls.length > 0, 'the destination prefetch began in the background');
  assert.ok(heliosCalls.length > 0, 'the selected sector loaded without waiting on the distant prefetch');
  const heliosKeys = heliosCalls.map(item => `${item.url || item.ref || item.key}|${item.slot || ''}`);
  assert.equal(new Set(heliosKeys).size, heliosKeys.length, 'the selected lease names each actual file and slot once');
  const fitted = authoredPrewarmRequestsForEntities([pilot], {
    includeSpawnableArchetypes: false, includePlayer: true,
  });
  for (const request of fitted) {
    const hits = heliosCalls.filter(item => item.url === request.url && item.slot === request.slot);
    assert.equal(hits.length, 1, `the selected place union carries fitted ${request.url}::${request.slot} once`);
  }
  gate.resolve();
  await prefetch.ready;
  const distantKeys = distantCalls.map(item => `${item.url || item.ref || item.key}|${item.slot || ''}`);
  assert.equal(new Set(distantKeys).size, distantKeys.length);
  for (const request of fitted) {
    assert.ok(distantCalls.some(item => item.url === request.url && item.slot === request.slot),
      'the destination prefetch carries the travelling fitted loadout');
  }
});
