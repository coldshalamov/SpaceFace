import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

import {
  render,
  serviceRenderMeshResidency,
} from '../src/render/renderer.js';
import {
  authoredPrefetchRadius,
  authoredResidencyEvictRadius,
  residencyEvictRadius,
  residencyPrefetchRadius,
} from '../src/render/tabletopPolicy.js';
import { insertFarActor } from '../src/world/farActorTable.js';
import { applyAsteroidFieldPresentationDelta, insertAsteroidFieldRock } from '../src/world/asteroidField.js';

function entity(id, {
  type = 'asteroid',
  sectorId = 'sector_neighbor',
  x = 0,
  z = 0,
} = {}) {
  return {
    id,
    type,
    alive: true,
    pos: { x, z },
    prevPos: { x, z },
    radius: 8,
    rot: 0,
    homeSectorId: sectorId,
    data: { homeSectorId: sectorId },
  };
}

function mesh(name) {
  const root = new THREE.Group();
  root.name = name;
  return root;
}

test('inbound hulls retain their cooked roots across repeated outer decode runway polls', () => {
  for (const method of ['reconcileMeshResidency', 'reconcileMeshes']) {
    for (const type of ['ship', 'wreck']) {
      const player = entity(1, { type: 'ship' });
      player.isPlayer = true;
      player.maxSpeed = 160;
      const inbound = entity(2, { type, x: authoredPrefetchRadius() - 10 });
      const root = mesh('cooked-inbound');
      inbound.mesh = root;
      const removed = [];
      const context = {
        state: {
          mode: 'flight', playerId: 1, player: {},
          entities: new Map([[1, player], [2, inbound]]), entityList: [player, inbound],
          world: {}, camera: { zoom: 144, fov: 50, aspect: 16 / 9, tilt: 60 },
          render: { activityFrame: {
            complete: true, renderGlassIds: new Set([1]), renderRunwayIds: new Set(),
          } },
        },
        renderer: {}, scene: { remove: (value) => removed.push(value) },
        _meshes: new Map([[1, mesh('player')], [2, root]]),
        _meshBuildQueue: [], _meshBuildQueueHead: 0, _meshBuildQueuedIds: new Set(),
        _meshResidencyShipCandidates: [], _meshResidencyOtherCandidates: [],
        _meshResidencySweep: {}, _initialMeshReconcileComplete: true,
        _unbindPresentationMesh() {}, _bindPresentationMesh() {},
        _drainMeshBuildQueue() { return 0; }, _publishAssetResidencyDiagnostics() {},
      };
      for (const x of [630, 650, 635, 660]) {
        inbound.pos.x = x;
        render[method].call(context);
        assert.equal(context._meshes.get(2), root, `${method} retains ${type} at ${x} WU`);
        assert.equal(context._meshBuildQueue.includes(2), false, 'no repeated build/compile/upload');
      }
      assert.equal(removed.length, 0);
      inbound.pos.x = authoredResidencyEvictRadius() + inbound.radius + 1;
      render[method].call(context);
      assert.equal(context._meshes.has(2), false, 'leaving the hysteresis band still releases residency');
      assert.deepEqual(removed, [root]);
    }
  }
});

test('ordinary residency poll keeps exact runway semantics in two retained collection passes', () => {
  const prefetch = residencyPrefetchRadius();
  const evict = residencyEvictRadius();
  const player = entity(1, { type: 'ship', sectorId: 'sector_current' });
  player.isPlayer = true;
  const currentFar = entity(2, { sectorId: 'sector_current', x: 9000 });
  const nearShip = entity(3, { type: 'ship', x: prefetch - 20 });
  const nearWorld = entity(4, { x: prefetch - 40 });
  const outsideAdmission = entity(5, { x: prefetch + 20 });
  const retainedHysteresis = entity(6, { x: evict - 20 });
  const evictedBeyondHysteresis = entity(7, { x: evict + 20 });
  const authoredNear = entity(8, { x: 100 });
  const entities = [
    player,
    currentFar,
    nearShip,
    nearWorld,
    outsideAdmission,
    retainedHysteresis,
    evictedBeyondHysteresis,
    authoredNear,
  ];
  const byId = new Map(entities.map((value) => [value.id, value]));
  const roots = new Map([
    [1, mesh('player')],
    [6, mesh('retained-hysteresis')],
    [7, mesh('evicted-beyond-hysteresis')],
    [8, mesh('authored-near')],
    [999, mesh('orphan')],
  ]);
  let authoredRequests = 0;
  roots.get(8).userData.requestAuthoredUpgrade = () => { authoredRequests++; };
  const removed = [];
  const unbound = [];
  let published = 0;
  let drainBudget = null;
  const context = {
    state: {
      mode: 'flight',
      playerId: 1,
      player: { targetId: null },
      entities: byId,
      entityList: entities,
      world: { currentSectorId: 'sector_current' },
    },
    renderer: {},
    scene: { remove: (root) => removed.push(root.name) },
    _meshes: roots,
    _asteroidInstancePool: null,
    _authoredSectorPrewarmPendingId: null,
    _meshBuildQueue: [],
    _meshBuildQueueHead: 0,
    _meshBuildQueuedIds: new Set(),
    _meshResidencyShipCandidates: [],
    _meshResidencyOtherCandidates: [],
    _meshResidencySweep: {
      meshVisits: 0,
      entityVisits: 0,
      queuedShips: 0,
      queuedOther: 0,
      evicted: 0,
      built: 0,
    },
    _shadowReceiversDirty: false,
    _unbindPresentationMesh: (id) => unbound.push(id),
    _drainMeshBuildQueue: (budget) => { drainBudget = budget; return 0; },
    _publishAssetResidencyDiagnostics: () => { published++; },
  };

  const result = render.reconcileMeshResidency.call(context);

  assert.deepEqual(removed.sort(), ['evicted-beyond-hysteresis', 'orphan']);
  assert.deepEqual(unbound.sort((a, b) => a - b), [7, 999]);
  assert.equal(roots.has(6), true, 'existing neighbour mesh keeps the approach eviction runway');
  assert.equal(roots.has(7), false, 'existing neighbour mesh evicts beyond the same hysteresis');
  assert.equal(roots.has(999), false, 'ownership pass keeps missed destroy-event self healing');
  assert.equal(authoredRequests, 1, 'near authored boundary keeps the existing prefetch request');
  assert.deepEqual(
    context._meshBuildQueue,
    [3, 4],
    'ship-first order is retained, far current-sector rocks stay dormant, and table-runway admission is exact',
  );
  assert.equal(context._meshBuildQueue.includes(2), false, '9000-unit current-sector asteroid is outside the runway');
  assert.equal(context._meshBuildQueue.includes(5), false);
  // The contract is bounded per-frame admission: the drain must use the module's configured
  // budget, whatever value the current tree sets it to (in-flight tuning changes the constant).
  const rendererSource = readFileSync(
    fileURLToPath(new URL('../src/render/renderer.js', import.meta.url)),
    'utf8',
  );
  const configuredBudget = Number(/const RUNTIME_MESH_BUILD_BUDGET = (\d+)/.exec(rendererSource)?.[1]);
  assert.ok(Number.isSafeInteger(configuredBudget) && configuredBudget > 0,
    'renderer must declare a positive bounded runtime mesh-build budget');
  assert.equal(drainBudget, configuredBudget,
    'runtime admission drains the configured bounded number of boundaries per frame');
  assert.equal(result.meshVisits, 5);
  assert.equal(result.entityVisits, entities.length);
  assert.equal(result.queuedShips, 1);
  assert.equal(result.queuedOther, 1);
  assert.equal(result.evicted, 2);
  assert.equal(published, 1);
  assert.deepEqual(context._meshResidencyShipCandidates, []);
  assert.deepEqual(context._meshResidencyOtherCandidates, []);
});

test('residency service runs full recovery once, then drains without repeating scans', () => {
  const calls = [];
  const owner = {
    _deferNoncriticalMeshStreaming: false,
    _renderResidencyPollS: 0,
    _meshReconcileDirty: true,
    _meshBuildQueue: [11, 12, 13],
    _meshBuildQueueHead: 0,
    reconcileMeshes() {
      calls.push('full');
      this._meshReconcileDirty = false;
      this._meshBuildQueueHead = 1;
    },
    reconcileMeshResidency() { calls.push('poll'); },
    _drainPendingMeshBuilds() {
      calls.push('drain');
      this._meshBuildQueueHead++;
    },
  };

  assert.equal(serviceRenderMeshResidency(owner, 1 / 60), 'full');
  // The reconcile frame folds the budgeted drain in rather than stranding the queue a
  // frame per poll — 'full' still means exactly one recovery scan, never a repeat.
  assert.deepEqual(calls, ['full', 'drain']);
  assert.equal(owner._renderResidencyPollS, 0.25);
  assert.equal(serviceRenderMeshResidency(owner, 1 / 60), 'drain');
  assert.deepEqual(calls, ['full', 'drain', 'drain']);
  assert.equal(serviceRenderMeshResidency(owner, 1 / 60), 'idle');
  assert.deepEqual(calls, ['full', 'drain', 'drain']);

  owner._renderResidencyPollS = 0;
  assert.equal(serviceRenderMeshResidency(owner, 1 / 60), 'poll');
  assert.deepEqual(calls, ['full', 'drain', 'drain', 'poll']);
});

test('continuous sector handoff defers the seam recovery scan through the visual blend', () => {
  const calls = [];
  const owner = {
    _deferNoncriticalMeshStreaming: false,
    _renderResidencyPollS: 0,
    _meshReconcileDirty: true,
    _sectorHandoffStreamHoldS: 1.5,
    _sectorHandoffSectorId: 'sector_ceres_belt',
    _authoredSectorPrewarmPendingId: 'sector_ceres_belt',
    _authoredSectorPrewarmPending: { active: true },
    _meshBuildQueue: [],
    _meshBuildQueueHead: 0,
    reconcileMeshes() { calls.push('full'); },
    reconcileMeshResidency() { calls.push('poll'); },
    _drainPendingMeshBuilds() { calls.push('drain'); },
  };

  assert.equal(serviceRenderMeshResidency(owner, 0.75), 'deferred');
  assert.equal(owner._meshReconcileDirty, true);
  assert.deepEqual(calls, []);

  assert.equal(serviceRenderMeshResidency(owner, 0.75), 'deferred');
  assert.equal(owner._meshReconcileDirty, false);
  assert.equal(owner._sectorHandoffSectorId, null);
  assert.equal(owner._authoredSectorPrewarmPendingId, null);
  assert.equal(owner._authoredSectorPrewarmPending, null);
  assert.deepEqual(calls, []);

  assert.equal(serviceRenderMeshResidency(owner, 1 / 60), 'poll');
  assert.deepEqual(calls, ['poll']);
});

test('an empty mesh queue discovers a dormant rock even while a retained poll is running', t => {
  const player = entity(1, { type: 'ship', x: 0, z: 0 });
  const state = {
    mode: 'flight',
    simTime: 60,
    playerId: player.id,
    entities: new Map([[player.id, player]]),
    entityList: [player],
    world: {},
    camera: { focus: { x: 2000, z: 0 }, zoom: 144, fov: 50, aspect: 16 / 9 },
    render: { firstPlayableFrameAt: 1, activityFrame: { complete: true } },
  };
  const seen = insertAsteroidFieldRock(state, { pos: { x: 33, z: 0 }, radius: 8 });
  const elsewhere = insertAsteroidFieldRock(state, { pos: { x: 0, z: 270 }, radius: 8 });
  const retired = insertAsteroidFieldRock(state, { pos: { x: 50, z: 0 }, radius: 8 });
  retired.alive = false;
  const superseded = insertAsteroidFieldRock(state, { pos: { x: 70, z: 0 }, radius: 8 });
  const promoted = entity(superseded.id, { x: 5000, z: 0 });
  state.entities.set(promoted.id, promoted);
  state.entityList.push(promoted);
  let drains = 0;
  const owner = {
    state,
    _renderResidencyPollS: 1,
    _meshBuildQueue: [],
    _meshBuildQueueHead: 0,
    _meshBuildQueuedIds: new Set(),
    _meshes: new Map([[player.id, {}]]),
    reconcileMeshResidency() { assert.fail('fixture must take the quiet-frame path'); },
    _drainPendingMeshBuilds() { drains++; },
  };

  assert.equal(serviceRenderMeshResidency(owner, 1 / 60), 'idle');
  let nowMs = performance.now();
  t.mock.method(performance, 'now', () => nowMs);
  const retainedPoll = (function* () {
    nowMs += 5;
    yield;
    assert.fail('the retained poll must stop after its first slice');
  })();
  owner._residencyPollIter = retainedPoll;
  owner._residencyPollEpoch = null;
  state.camera.focus.x = 0;
  assert.equal(serviceRenderMeshResidency(owner, 1 / 60), 'poll');
  assert.equal(owner._residencyPollIter, retainedPoll);
  assert.deepEqual(owner._meshBuildQueue, [seen.id]);
  assert.equal(drains, 1, 'discover and drain the on-glass arrival on the poll frame');
  assert.equal(owner._meshBuildQueuedIds.has(elsewhere.id), false);
  assert.equal(owner._meshBuildQueuedIds.has(retired.id), false);
  assert.equal(owner._meshBuildQueuedIds.has(superseded.id), false);
  assert.equal(state.entities.has(seen.id), false, 'visual admission must not promote the rock');
  retainedPoll.return();
  owner._residencyPollIter = null;
  serviceRenderMeshResidency(owner, 1 / 60);
  assert.deepEqual(owner._meshBuildQueue, [seen.id], 'repeat discovery deduplicates the pending build');
});

test('a same-cell field update cannot restart the visible-rock discovery slice', () => {
  const player = entity(1, { type: 'ship' });
  const state = {
    mode: 'flight', simTime: 60, playerId: player.id, entities: new Map([[player.id, player]]),
    entityList: [player], world: {},
    camera: { focus: { x: 0, z: 0 }, zoom: 144, fov: 50, aspect: 16 / 9 },
    render: { firstPlayableFrameAt: 1, activityFrame: { complete: true } },
  };
  const outside = insertAsteroidFieldRock(state, { pos: { x: -270, z: 0 } });
  for (let index = 1; index < 256; index++) {
    insertAsteroidFieldRock(state, { pos: { x: -270, z: 0 } });
  }
  const inside = insertAsteroidFieldRock(state, { pos: { x: 33, z: 0 } });
  const owner = {
    state, _renderResidencyPollS: 1, _meshBuildQueue: [], _meshBuildQueueHead: 0,
    _meshBuildQueuedIds: new Set(), _meshes: new Map([[player.id, {}]]),
    _drainPendingMeshBuilds() {},
  };

  assert.equal(serviceRenderMeshResidency(owner, 1 / 60), 'idle');
  applyAsteroidFieldPresentationDelta(state, [{
    id: outside.id, kind: 'rock', x: -269, z: 0, radius: outside.radius, lastExactT: state.simTime,
  }]);
  assert.equal(serviceRenderMeshResidency(owner, 1 / 60), 'drain');
  assert.deepEqual(owner._meshBuildQueue, [inside.id]);
});

test('hold-expiry releases the pinned incoming sector prewarm instead of faulting', () => {
  const calls = [];
  const released = [];
  const aborted = [];
  const prewarm = {
    active: true,
    sectorId: 'sector_ceres_belt',
    owner: { id: 'prewarm-residency-owner' },
    boundaryRecords: [{ id: 'boundary-1' }],
  };
  const owner = {
    _deferNoncriticalMeshStreaming: false,
    _renderResidencyPollS: 0,
    _meshReconcileDirty: true,
    _sectorHandoffStreamHoldS: 0.4,
    _sectorHandoffSectorId: 'sector_ceres_belt',
    _incomingSectorPrewarm: prewarm,
    _sectorBoundaryPreparations: {
      abortRecords: (records, reason) => { aborted.push([records, reason]); return Promise.resolve([]); },
    },
    _assetResidency: {
      releaseOwner: (residencyOwner, reason) => { released.push([residencyOwner, reason]); return 1; },
    },
    _meshBuildQueue: [],
    _meshBuildQueueHead: 0,
    reconcileMeshes() { calls.push('full'); },
    reconcileMeshResidency() { calls.push('poll'); },
    _drainPendingMeshBuilds() { calls.push('drain'); },
  };

  // The hold draining to zero on this tick used to reach a `releaseSectorPrewarm` that
  // only existed inside the prewarm controller's method scope — a ReferenceError that
  // tryPresentedCall swallowed, leaking the record's residency pin and stranding the
  // rest of the hold-expiry cleanup. Now the same module release path serves both sites.
  assert.equal(serviceRenderMeshResidency(owner, 0.5), 'deferred');
  assert.equal(prewarm.active, false);
  assert.equal(owner._incomingSectorPrewarm, null);
  assert.deepEqual(released, [[prewarm.owner, 'continuous-sector-entry-uses-spatial-runway']]);
  assert.deepEqual(aborted, [[prewarm.boundaryRecords, 'continuous-sector-entry-uses-spatial-runway']]);
});

test('stable 400-entity poll halves collection visits and removes all redundant rebinds', () => {
  const player = entity(1, { type: 'ship', sectorId: 'sector_current' });
  player.isPlayer = true;
  const entities = [player];
  const roots = new Map();
  for (let id = 1; id <= 400; id++) {
    const value = id === 1
      ? player
      : entity(id, { sectorId: 'sector_current', x: (id % 40) * 5 });
    if (id !== 1) entities.push(value);
    roots.set(id, mesh(`root-${id}`));
  }
  const context = {
    state: {
      mode: 'flight',
      playerId: 1,
      player: { targetId: null },
      entities: new Map(entities.map((value) => [value.id, value])),
      entityList: entities,
      world: { currentSectorId: 'sector_current' },
    },
    renderer: {},
    scene: { remove() {} },
    _meshes: roots,
    _asteroidInstancePool: null,
    _authoredSectorPrewarmPendingId: 'sector_current',
    _meshBuildQueue: [],
    _meshBuildQueueHead: 0,
    _meshBuildQueuedIds: new Set(),
    _meshResidencyShipCandidates: [],
    _meshResidencyOtherCandidates: [],
    _meshResidencySweep: {
      meshVisits: 0,
      entityVisits: 0,
      queuedShips: 0,
      queuedOther: 0,
      evicted: 0,
      built: 0,
    },
    _shadowReceiversDirty: false,
    _unbindPresentationMesh() { throw new Error('stable roots must not unbind'); },
    _drainMeshBuildQueue: () => 0,
    _publishAssetResidencyDiagnostics() {},
  };

  const result = render.reconcileMeshResidency.call(context);
  const priorCollectionVisits = roots.size * 2 + entities.length * 2;
  const currentCollectionVisits = result.meshVisits + result.entityVisits;
  assert.equal(priorCollectionVisits, 1600);
  assert.equal(currentCollectionVisits, 800);
  assert.equal(currentCollectionVisits / priorCollectionVisits, 0.5);
  assert.equal(context._meshBuildQueue.length, 0);
});

test('ordinary poll admits a nearby far-actor hull before it hits the glass', () => {
  const prefetch = residencyPrefetchRadius();
  const player = entity(1, { type: 'ship', sectorId: 'sector_current' });
  player.isPlayer = true;
  const entities = [player];
  const byId = new Map([[1, player]]);
  const state = {
    mode: 'flight',
    playerId: 1,
    player: { targetId: null },
    entities: byId,
    entityList: entities,
    world: { currentSectorId: 'sector_current' },
  };
  const rec = insertFarActor(state, {
    id: 64,
    type: 'ship',
    pos: { x: prefetch - 25, z: 0 },
    vel: { x: -40, z: 0 },
    rot: 0,
    radius: 8,
    mass: 20,
    hull: 40,
    hullMax: 40,
    team: 1,
    data: { trafficRole: 'hauler' },
    flags: {},
  });
  const context = {
    state,
    renderer: {},
    scene: { remove() {} },
    _meshes: new Map([[1, mesh('player')]]),
    _asteroidInstancePool: null,
    _authoredSectorPrewarmPendingId: null,
    _meshBuildQueue: [],
    _meshBuildQueueHead: 0,
    _meshBuildQueuedIds: new Set(),
    _meshResidencyShipCandidates: [],
    _meshResidencyOtherCandidates: [],
    _meshResidencySweep: {
      meshVisits: 0,
      entityVisits: 0,
      queuedShips: 0,
      queuedOther: 0,
      evicted: 0,
      built: 0,
    },
    _unbindPresentationMesh() {},
    _drainMeshBuildQueue: () => 0,
    _publishAssetResidencyDiagnostics() {},
  };

  const result = render.reconcileMeshResidency.call(context);
  assert.deepEqual(context._meshBuildQueue, [rec.id]);
  assert.equal(result.queuedShips, 1);
});
