import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import {
  authoredAssetStatus,
  collectPerformanceProgramInventory,
  collectPerformancePipelineReadiness,
  collectPerformanceSceneStructure,
  comparePerformanceProgramInventories,
  isPerformancePipelineSettled,
  performanceAdmissionHorizonMs,
  performancePipelineFingerprint,
} from '../scripts/lib/performanceSceneMetrics.mjs';
import { authoredPrefetchRadius, tableTravelSpeed } from '../src/render/tabletopPolicy.js';
import { stageLoadSession } from '../src/render/loadSession.js';

test('performance warmup settles terminal fallbacks but the strict fallback budget remains', () => {
  const source = readFileSync(new URL('../scripts/probe-performance-profile.mjs', import.meta.url), 'utf8');
  const warmup = source.slice(
    source.indexOf('async function waitForAuthoredAssetsSteady'),
    source.indexOf('async function waitForFramePacingSteady'),
  );
  assert.doesNotMatch(warmup, /ready:[\s\S]{0,300}?nonAuthored\s*===\s*0/,
    'terminal unavailable assets are quiescent and must not turn warmup into a timeout');
  assert.match(source, /budget\('content\.authoredShipFallbacks\.max',[\s\S]{0,100}?<=',\s*0/,
    'the strict profile must still fail any authored fallback');
});

test('program inventories name exact boundary admissions without entering warmup fingerprints', () => {
  const first = { id: 4, name: 'physical', cacheKey: 'physical,lights:4', usedTimes: 2 };
  const late = { id: 9, name: 'physical', cacheKey: 'physical,lights:5', usedTimes: 1 };
  const state = { render: { renderer: { info: { programs: [first] } } } };
  const start = collectPerformanceProgramInventory({ state });
  state.render.renderer.info.programs.push(late);
  const end = collectPerformanceProgramInventory({ state });
  const delta = comparePerformanceProgramInventories(start, end);

  assert.equal(start.count, 1);
  assert.equal(end.count, 2);
  assert.equal(delta.available, true);
  assert.equal(delta.countDelta, 1);
  assert.deepEqual(delta.added, [{
    identity: 'physical,lights:5',
    id: 9,
    name: 'physical',
    cacheKey: 'physical,lights:5',
    usedTimes: 1,
  }]);
  assert.deepEqual(delta.removed, []);
  assert.equal(Object.hasOwn(performancePipelineFingerprint({ programCount: 2 }), 'programInventory'), false);
});

function node(properties = {}, children = []) {
  const value = { visible: true, userData: {}, children, ...properties };
  for (const child of children) child.parent = value;
  value.traverse = (visit) => {
    visit(value);
    for (const child of children) child.traverse ? child.traverse(visit) : visit(child);
  };
  return value;
}

test('scene metrics count actual visible instances, surfaces, semantic roles, and HLOD', () => {
  const canopy = node({
    isMesh: true,
    name: 'Canopy',
    castShadow: true,
    material: { name: 'Glass', transparent: true, blending: 1, depthWrite: false },
    userData: { spacefaceTags: { canopy: true } },
  });
  const plume = node({
    isMesh: true,
    name: 'Drive Plume',
    material: { name: 'Plume', transparent: true, blending: 2 },
    userData: { spacefaceTags: { drive: 'plume' }, spacefacePartUrl: 'engines/test.glb' },
  });
  const hull = node({
    isInstancedMesh: true,
    isMesh: true,
    count: 10,
    instanceMatrix: { count: 64 },
    material: { name: 'Hull', transparent: false, blending: 1 },
    userData: { spacefaceInstancePool: true },
  });
  const rigidPackageBatch = node({
    isBatchedMesh: true,
    isMesh: true,
    instanceCount: 8,
    maxInstanceCount: 64,
    material: { name: 'Hull', transparent: false, blending: 1 },
    userData: { spacefaceInstancePool: true, spacefaceVisibleInstanceCount: 6 },
  });
  const stationMesh = node({ isMesh: true, material: { name: 'Station', transparent: false } });
  const shipRoot = node({ userData: { authoredAssetState: 'authored' } }, [canopy, plume]);
  const stationRoot = node({}, [stationMesh]);
  const scene = node({}, [shipRoot, stationRoot, hull, rigidPackageBatch]);
  const ship = { type: 'ship', alive: true, mesh: shipRoot, data: {} };
  const station = { type: 'station', alive: true, mesh: stationRoot, data: { stationId: 'station_test' } };
  const state = {
    entityList: [ship, station],
    render: { scene, hlod: { hlodDetailedVisible: 2, hlodProxyVisible: 3, hlodObjectsSwapped: 4 } },
  };
  const result = collectPerformanceSceneStructure({
    state,
    diagnostics: { memory: { geometries: 7, textures: 8, programs: 9 }, post: { renderTargetCount: 5 } },
  });
  assert.equal(result.visibleMeshes, 5);
  assert.equal(result.visibleInstances, 19);
  assert.deepEqual(result.surfaces, { opaque: 3, transparent: 2 });
  assert.equal(result.roles.canopy, 1);
  assert.equal(result.roles.plume, 1);
  assert.equal(result.roles.shadowCaster, 1);
  assert.deepEqual(result.authoredShipAdmission, {
    relevant: 1,
    ready: 1,
    pending: 0,
    fallback: 0,
    missingMesh: 0,
    ignoredNonresident: 0,
    missingMeshEntities: [],
    fallbackEntities: [],
  });
  assert.equal(result.instancedMeshes, 1);
  assert.equal(result.batchedMeshes, 1);
  assert.equal(result.authoredPools.visibleChunks, 2);
  assert.equal(result.authoredPools.visibleInstances, 16);
  assert.equal(result.authoredPools.batchedRigidChunks, 1);
  assert.equal(result.authoredPools.instancedChunks, 1);
  assert.equal(result.stationPlaceHlod.stationEntities, 1);
  assert.equal(result.stationPlaceHlod.stationVisibleMeshes, 1);
  assert.equal(result.stationPlaceHlod.proxyVisible, 3);
  assert.deepEqual(result.memory, { geometries: 7, textures: 8, programs: 9, renderTargets: 5 });
});

test('pipeline readiness exposes queue, fallback, admission, residency, and recent resource truth', () => {
  const originalPerformance = globalThis.performance;
  Object.defineProperty(globalThis, 'performance', {
    configurable: true,
    value: {
      getEntriesByType: () => [
        { name: 'http://localhost/assets/ships/release/parts/test.glb', startTime: 12, duration: 3, transferSize: 4, decodedBodySize: 5 },
        { name: 'http://localhost/src/main.js', startTime: 13, duration: 1, transferSize: 2, decodedBodySize: 2 },
      ],
    },
  });
  try {
    const scene = { userData: { authoredUpgradeDiagnostics: {
      activeJobs: 1,
      maxConcurrentJobs: 2,
      maxConcurrentDecode: 1,
      jobs: [{ status: 'authored', durationMs: 3, nested: {} }],
    } } };
    const state = {
      entityList: [{ type: 'ship', alive: true, mesh: { userData: { authoredAssetState: 'fallback' } } }],
      render: stageLoadSession({
        scene,
        authoredPartLibraryReady: Promise.resolve(),
        'promises.pipelinePrecompile': Promise.resolve(),
        'promises.exactPipelineWarmup': Promise.resolve(),
        assetResidency: { residentBytes: 123, nested: {} },
      }),
    };
    const renderSystem = { _meshBuildQueue: [1, 2, 3], _meshBuildQueueHead: 1, _meshReconcileDirty: true };
    const result = collectPerformancePipelineReadiness({
      state,
      registry: { get: () => renderSystem },
      diagnostics: { memory: { programs: 9, geometries: 7, textures: 8 } },
      resourceStartTime: 10,
    });
    assert.equal(result.authoredReady, false);
    assert.equal(result.authoredFallbackCount, 1);
    assert.equal(result.meshBuildQueueRemaining, 2);
    assert.equal(result.meshReconcileDirty, true);
    assert.equal(result.programCount, 9);
    assert.equal(result.geometryCount, 7);
    assert.equal(result.textureCount, 8);
    assert.equal(result.recentResources.length, 1);
    assert.equal(result.recentAdmissions[0].status, 'authored');
    assert.deepEqual(result.assetResidency, { residentBytes: 123 });
  } finally {
    Object.defineProperty(globalThis, 'performance', { configurable: true, value: originalPerformance });
  }
});

test('pipeline warmup fingerprint tracks compile, admission, queue, and residency quiescence', () => {
  const readiness = {
    programCount: 42,
    geometryCount: 65,
    textureCount: 198,
    activeAdmissionJobs: 0,
    meshBuildQueueRemaining: 0,
    meshReconcileDirty: false,
    pipelineCompilePending: 0,
    authoredPendingCount: 4,
    authoredPendingAdmissionRiskCount: 0,
    assetResidency: { residentAssets: 27, residentResources: 799, residentBytes: 123 },
    recentResources: [{ name: 'ignored-by-fingerprint.glb' }],
  };
  assert.deepEqual(performancePipelineFingerprint(readiness), {
    programCount: 42,
    geometryCount: 65,
    textureCount: 198,
    activeAdmissionJobs: 0,
    meshBuildQueueRemaining: 0,
    meshReconcileDirty: false,
    pipelineCompilePending: 0,
    sectorPrewarmSettlePending: false,
    archetypeWarmPending: false,
    authoredPendingCount: 4,
    authoredPendingAdmissionRiskCount: 0,
    residentAssets: 27,
    residentResources: 799,
  });
  assert.equal(isPerformancePipelineSettled(readiness), true);

  for (const unsettled of [
    { activeAdmissionJobs: 1 },
    { meshBuildQueueRemaining: 1 },
    { meshReconcileDirty: true },
    { pipelineCompilePending: 1 },
    { sectorPrewarmSettlePending: true },
    { archetypeWarmPending: true },
    { authoredPendingAdmissionRiskCount: 1 },
    { programCount: null },
    { geometryCount: null },
    { textureCount: null },
  ]) {
    assert.equal(isPerformancePipelineSettled({ ...readiness, ...unsettled }), false);
  }
});

test('pipeline warmup predicts inbound authored admission across the measured horizon', () => {
  const player = {
    id: 1,
    type: 'ship',
    alive: true,
    isPlayer: true,
    pos: { x: 0, z: 0 },
    vel: { x: 0, z: 0 },
    presentationAdmission: 'ready',
    mesh: { userData: { authoredAssetState: 'authored' } },
  };
  const inbound = {
    id: 2,
    type: 'ship',
    alive: true,
    pos: { x: 0, z: 0 }, // placed below, just outside the live authored decode radius
    vel: { x: -190, z: 0 },
    presentationAdmission: 'pending',
    mesh: { userData: { authoredAssetState: 'awaiting-authored-admission' } },
    data: { defId: 'ship_kestrel' },
  };
  const outbound = {
    id: 3,
    type: 'ship',
    alive: true,
    pos: { x: 1800, z: 0 },
    vel: { x: 190, z: 0 },
    presentationAdmission: 'pending',
    mesh: { userData: { authoredAssetState: 'awaiting-authored-admission' } },
    data: { defId: 'ship_wasp' },
  };
  const state = {
    playerId: 1,
    player: { targetId: null },
    entities: new Map([[1, player], [2, inbound], [3, outbound]]),
    entityList: [player, inbound, outbound],
    render: { scene: { userData: { authoredUpgradeDiagnostics: { activeJobs: 0, jobs: [] } } } },
  };
  // Derive the boundary from the tabletop policy instead of a fixed distance: the inbound hull starts
  // outside the authored decode radius and closes at 190 WU/s, crossing it four seconds into the
  // five-second measured horizon. (A fixed 2488 WU start stopped crossing when the radius became 4 s.)
  const decodeRadius = authoredPrefetchRadius(tableTravelSpeed(state));
  inbound.pos.x = decodeRadius + 190 * 4;
  const renderSystem = { _meshBuildQueue: [], _meshBuildQueueHead: 0, _meshReconcileDirty: false };
  const options = {
    state,
    registry: { get: () => renderSystem },
    diagnostics: { memory: { programs: 9, geometries: 7, textures: 8 } },
  };

  const now = collectPerformancePipelineReadiness(options);
  assert.equal(now.authoredPendingAdmissionRiskCount, 0,
    'the live zero-horizon predicate must not start a boundary still outside the decode radius');

  const measured = collectPerformancePipelineReadiness({ ...options, measurementHorizonMs: 5_000 });
  assert.deepEqual(measured.authoredPendingAdmissionRiskEntities.map((entity) => entity.id), [2]);
  assert.equal(isPerformancePipelineSettled(measured), false,
    'an inbound boundary that will enter the runway during sampling must hold the warmup gate');

  assert.equal(performanceAdmissionHorizonMs(5_000, 1), 5_000);
  assert.equal(performanceAdmissionHorizonMs(5_000, 0.5), 2_500);
  assert.equal(performanceAdmissionHorizonMs(5_000, 0), 0);
  const docked = collectPerformancePipelineReadiness({
    ...options,
    measurementHorizonMs: performanceAdmissionHorizonMs(5_000, 0),
  });
  assert.equal(docked.authoredPendingAdmissionRiskCount, 0,
    'a timeScale=0 docked sample must not project frozen entity velocity into its wall-time window');
  assert.equal(isPerformancePipelineSettled(docked), true);
});

test('invisible pending authored admission is not misreported as a procedural fallback', () => {
  const authored = {
    type: 'ship',
    alive: true,
    presentationAdmission: 'ready',
    mesh: { userData: { authoredAssetState: 'authored' } },
  };
  const pending = {
    type: 'ship',
    alive: true,
    presentationAdmission: 'pending',
    mesh: { userData: { authoredAssetState: 'awaiting-authored-admission' } },
  };
  const state = { entityList: [authored, pending], render: {} };
  assert.deepEqual(authoredAssetStatus(state), {
    shipCount: 2,
    readyCount: 1,
    pendingCount: 1,
    fallbackCount: 0,
    missingMeshCount: 0,
    ignoredNonresidentCount: 0,
    missingMeshEntities: [],
    fallbackEntities: [],
    entities: [
      { id: null, defId: null, trafficRole: null, sectorId: null, distanceToPlayer: null, admission: 'ready', assetState: 'authored' },
      { id: null, defId: null, trafficRole: null, sectorId: null, distanceToPlayer: null, admission: 'pending', assetState: 'awaiting-authored-admission' },
    ],
  });
  const readiness = collectPerformancePipelineReadiness({ state });
  assert.equal(readiness.authoredReady, true);
  assert.equal(readiness.authoredPresentedCount, 1);
  assert.equal(readiness.authoredPendingCount, 1);
  assert.equal(readiness.authoredFallbackCount, 0);
  const structure = collectPerformanceSceneStructure({ state });
  assert.deepEqual(structure.authoredShipStates, {
    authored: 1,
    'awaiting-authored-admission': 1,
  });
  assert.equal(structure.authoredShipAdmission.pending, 1);
  assert.equal(structure.authoredShipAdmission.fallback, 0);

  pending.presentationAdmission = 'unavailable';
  pending.mesh.userData.authoredAssetState = 'fallback-after-error';
  const failed = collectPerformancePipelineReadiness({ state });
  assert.equal(failed.authoredReady, false);
  assert.equal(failed.authoredFallbackCount, 1);
});

test('authored readiness excludes reduced neighbour ships from current-sector fallback truth', () => {
  const current = {
    id: 1,
    type: 'ship',
    alive: true,
    homeSectorId: 'sector_current',
    presentationAdmission: 'ready',
    mesh: { userData: { authoredAssetState: 'authored' } },
    data: { defId: 'ship_kestrel' },
  };
  const reducedNeighbour = {
    id: 2,
    type: 'ship',
    alive: true,
    homeSectorId: 'sector_neighbour',
    data: { defId: 'ship_wasp' },
  };
  const state = {
    playerId: 1,
    entityList: [current, reducedNeighbour],
    world: { currentSectorId: 'sector_current' },
    render: {},
  };

  const status = authoredAssetStatus(state);
  assert.equal(status.shipCount, 1);
  assert.equal(status.readyCount, 1);
  assert.equal(status.fallbackCount, 0);
  assert.equal(status.ignoredNonresidentCount, 1);
  assert.deepEqual(status.entities.map((entry) => entry.id), [1]);
});
