import assert from 'node:assert/strict';
import test from 'node:test';
import { setImmediate } from 'node:timers/promises';
import * as THREE from '../vendor/three.module.js';
import { FOUNDRY_ARENA_ID } from '../src/data/survivalArenas.js';
import { createOrdinaryFlightPicture } from '../src/render/ordinaryFlightPicture.js';
import { authoredCriticalVisualReadiness, isWindowRecoveryNativeFoundryFurniture } from '../src/render/partsLibrary.js';
import { createVisualFactory } from '../src/render/visualFactory.js';
import { representativeCombatActorRecipe } from '../src/runtime/representativeCombatActors.js';
import { ARENA_ROOM_OWNER, planArenaInstall } from '../src/systems/survivalArena.js';
import { collectOpeningSubmissionLeaves } from '../src/render/openingSubmissionPlan.js';
import { SECTOR_BOUNDARY_PREPARATION_STATE } from '../src/render/runtime/sectorPrewarmPopulation.js';
import {
  captureWindowRecoveryColor, entityIsOnReadableGlass, isCoveredSwarmWindowRecovery, isWindowRecoveryAuthoredBlocker, openingAuthoredRoot,
  prioritizeWindowRecoveryMeshBuild,
  refreshWindowRecoveryMeshScope, render, serviceRenderMeshResidency,
  requestWindowRecoveryAuthoredBlockers, requestWindowRecoveryAuthoredUpgrade,
  windowRecoveryCookMatches,
  windowRecoveryLineSubmitted, windowRecoveryOwnedRoot, windowRecoveryPendingCook,
  windowRecoveryRequiredColor, windowRecoveryRootColor,
} from '../src/render/renderer.js';

test('covered Foundry plate requires its native drawable and fresh world color', () => {
  const recipe = representativeCombatActorRecipe(1_099_999_001);
  const plate = { id: 15, type: recipe.type, radius: recipe.radius, collides: true,
    occupantGeneration: 15, data: { ...recipe.data, roomSolidId: `survival-room-w32-${recipe.data.roomToyId}` } };
  const player = { id: 1, type: 'ship', mesh: { userData: { authoredAssetState: 'authored' } } };
  const state = { mode: 'flight', playerId: player.id, entityList: [player, plate],
    entities: new Map([[player.id, player], [plate.id, plate]]),
    render: { activityFrame: { renderGlassIds: new Set([plate.id]) } } };
  const readiness = () => authoredCriticalVisualReadiness(state, { windowRecovery: true });
  assert.equal(readiness().ready, false);
  const root = plate.mesh = createVisualFactory().build(plate);
  new THREE.Scene().add(root);
  root.userData.presentationOccupantGeneration = plate.occupantGeneration;
  assert.equal(isWindowRecoveryNativeFoundryFurniture(plate, root), true);
  assert.equal(readiness().ready, true);
  assert.equal(readiness().pipelineReady, true);
  assert.ok(readiness().flightReady.roles.some(({ metadata }) => metadata?.id === plate.id));
  assert.equal(authoredCriticalVisualReadiness(state).ready, false, 'ordinary authored readiness stays unchanged');

  const leaves = collectOpeningSubmissionLeaves(root);
  assert.ok(leaves.length > 0);
  assert.equal(windowRecoveryRequiredColor(leaves, new Set()), false);
  assert.equal(windowRecoveryRequiredColor(leaves, new Set(leaves)), true);
  root.visible = false;
  assert.equal(readiness().ready, false);
  root.visible = true;
  root.userData.presentationOccupantGeneration--;
  assert.equal(readiness().ready, false);
  root.userData.presentationOccupantGeneration++;
  plate.data.packagedPropFile = 'authored.glb';
  assert.equal(readiness().ready, false);
});

test('covered Foundry room gate keeps exact native color proof', () => {
  const { toys } = planArenaInstall({ arenaId: FOUNDRY_ARENA_ID, arenaPhase: 'furnace_active', wave: 32, seed: 73311,
    anchor: { x: -1900, z: -2200 }, laneGate: 'nw' });
  const toy = toys.find(({ id }) => id === 'foundry_gate_b');
  assert.deepEqual(toy.pos, { x: -2204.0559159102154, z: -2348.492424049175 });
  const gate = { id: 18, type: 'station', radius: toy.radius, pos: toy.pos, collides: true,
    occupantGeneration: 18, data: {
      roomOwner: ARENA_ROOM_OWNER, roomSolidId: `survival-room-w32-${toy.id}`,
      roomToyId: toy.id, roomKind: toy.kind, roomDynamic: false,
      nocturne: toy.nocturne, propRole: null, surfaceMaterial: toy.material,
    } };
  const root = createVisualFactory().build(gate);
  new THREE.Scene().add(root);
  root.userData.presentationOccupantGeneration = gate.occupantGeneration;
  assert.equal(isWindowRecoveryNativeFoundryFurniture(gate, root), true);
  const leaves = collectOpeningSubmissionLeaves(root);
  assert.ok(leaves.length > 0);
  assert.equal(windowRecoveryRequiredColor(leaves, new Set()), false);
  assert.equal(windowRecoveryRequiredColor(leaves, new Set(leaves)), true);
  assert.equal(isWindowRecoveryNativeFoundryFurniture({ ...gate,
    data: { ...gate.data, roomToyId: 'off-catalog-gate', roomSolidId: 'survival-room-w32-off-catalog-gate' },
  }, root), false);
  assert.equal(isWindowRecoveryNativeFoundryFurniture({ ...gate,
    data: { ...gate.data, packagedPropFile: 'places/another-gate.glb' },
  }, root), false);
});

test('covered Swarm window recovery takes protected admission only for the authoritative arena entry', () => {
  const state = {
    mode: 'flight',
    run: { kind: 'survival', arenaId: FOUNDRY_ARENA_ID },
    world: { currentSectorId: 'sector_helios_prime', enterSerial: 3 },
    render: { workerPictureRecovering: true, windowGpuParked: false },
  };
  const entry = { sectorId: state.world.currentSectorId, arenaId: state.run.arenaId, enterEpoch: 3 };
  assert.equal(isCoveredSwarmWindowRecovery(state, entry), true);
  assert.equal(isCoveredSwarmWindowRecovery(state, { ...entry, enterEpoch: 2 }), false);
  assert.equal(isCoveredSwarmWindowRecovery(state, { ...entry, arenaId: 'ceres_belt' }), false);
  state.world.currentSectorId = 'sector_ceres_belt';
  assert.equal(isCoveredSwarmWindowRecovery(state, { ...entry, sectorId: state.world.currentSectorId }), false);
  state.world.currentSectorId = entry.sectorId;
  state.render.windowGpuParked = true;
  assert.equal(isCoveredSwarmWindowRecovery(state, entry), false);
  state.render.windowGpuParked = false;
  state.render.workerPictureRecovering = false;
  assert.equal(isCoveredSwarmWindowRecovery(state, entry), false);
});

test('authored recovery accepts camera-culled drawables only while they remain outside the frustum', () => {
  const root = new THREE.Group();
  const material = new THREE.MeshBasicMaterial();
  const leaf = new THREE.Mesh(new THREE.BoxGeometry(), material);
  root.add(leaf);
  root.position.set(100, 0, -5);
  root.updateMatrixWorld(true);
  const chase = new THREE.PerspectiveCamera(55, 1, 0.1, 500);
  const camera = () => {
    chase.updateMatrixWorld(true);
    return { layers: chase.layers, frustum: new THREE.Frustum().setFromProjectionMatrix(
      new THREE.Matrix4().multiplyMatrices(chase.projectionMatrix, chase.matrixWorldInverse),
    ) };
  };
  const proof = (options = {}) => {
    const view = camera();
    const leaves = collectOpeningSubmissionLeaves(root, { camera: view });
    return windowRecoveryRootColor(root, view, leaves, new Set(), { allowFrustumExclusion: true, ...options });
  };
  assert.deepEqual(proof().leaves, [leaf], 'culled geometry still goes through residency checks');
  assert.equal(proof().offCamera, true);
  assert.equal(proof({ eligiblePool: true }).ready, false);
  assert.equal(proof({ eligiblePool: true, pooledSourceDrawn: true }).ready, true);
  assert.equal(proof({ allowFrustumExclusion: false }).ready, false);
  chase.lookAt(root.position);
  assert.equal(proof().ready, false, 'camera entry needs a new submitted color witness');
  chase.lookAt(0, 0, -5);
  root.visible = false;
  assert.equal(proof().ready, false);
  root.visible = true;
  root.remove(leaf);
  assert.equal(proof().ready, false);
});

test('held first-flight residency services one exact recovery row through the protected drain', () => {
  for (const outcome of ['mount', 'failure', 'stale', 'resize']) {
    const station = { id: 2, type: 'station', homeSectorId: 'helios', occupantGeneration: 2, pos: { x: 50000, z: 50000 } };
    const ambient = { id: 8, type: 'fx', pos: { x: 60000, z: 60000 } };
    const world = { currentSectorId: 'helios', enterSerial: 4 };
    const renderState = { admissionRunGeneration: 2, workerPictureRecovering: true };
    const state = { mode: 'flight', simTime: 3.67, render: renderState, world,
      entities: new Map([[2, station], [8, ambient]]) };
    const context = {};
    const attempts = [];
    const owner = {
      state, renderer: { properties: context }, _authoredPreparationEpoch: 1,
      _meshes: new Map(), _meshBuildQueueHead: 0, _meshBuildQueue: [8, 2], _meshBuildQueuedIds: new Set([8, 2]),
      _holdExemptCollectS: 1, _streamCensusS: 1,
      _drainProtectedFirstFlightBuildsSteps: render._drainProtectedFirstFlightBuildsSteps,
      _drainMeshBuildQueueSteps: render._drainMeshBuildQueueSteps,
      _frameMembrane: { toLocal: pos => pos }, _syncShadowCasterPolicyChecked() {}, _bindPresentationMesh() {},
      scene: new THREE.Scene(),
      vf: { build(entity) { attempts.push(entity); return outcome === 'mount' ? new THREE.Group() : null; } },
    };
    const blockers = [{ kind: 'place', id: '2', metadata: { id: 2 } }];
    const scope = refreshWindowRecoveryMeshScope(owner, blockers);
    if (outcome === 'stale' || outcome === 'resize') {
      owner._protectedFirstFlightDrainIter = owner._drainProtectedFirstFlightBuildsSteps();
      assert.equal(owner._protectedFirstFlightDrainIter.next().done, false);
      if (outcome === 'stale') state.world = { ...world };
      else owner._authoredPreparationEpoch++;
    }
    for (let beat = 0; beat < 4; beat++) {
      assert.equal(serviceRenderMeshResidency(owner, 0), 'held-first-flight');
      if (outcome === 'mount' || outcome === 'failure') {
        assert.equal(refreshWindowRecoveryMeshScope(owner, blockers), scope,
          'a covered draw refresh does not cancel the suspended drain');
      }
    }
    assert.deepEqual(attempts, outcome === 'mount' || outcome === 'failure' ? [station] : [], outcome);
    assert.equal(owner._meshes.has(2), outcome === 'mount', outcome);
    assert.equal(owner._meshBuildQueuedIds.has(8), true, outcome);
  }
});

test('covered recovery owns an off-runway required station build in the existing queue', () => {
  const station = { id: 2, type: 'station', homeSectorId: 'helios', occupantGeneration: 2, pos: { x: 50000, z: 50000 } };
  const world = { currentSectorId: 'helios', enterSerial: 4 };
  const renderState = { admissionRunGeneration: 2, workerPictureRecovering: true, lastPresentDtMs: 300 };
  const state = { mode: 'flight', simTime: 1, render: renderState, world, entities: new Map([[2, station]]) };
  const context = {};
  const scope = { state, render: renderState, world, context, sectorId: 'helios', enterSerial: 4, admission: 2,
    requiredRows: new Map([[2, { facade: station, life: 2 }]]) };
  const owner = {
    state, renderer: { properties: context }, _windowRecoveryWaitScope: scope, _meshes: new Map(),
    _meshBuildQueueHead: 0, _meshBuildQueue: [8], _meshBuildQueuedIds: new Set([8]),
    _initialMeshReconcileComplete: true,
  };
  assert.equal(entityIsOnReadableGlass(station, state), false);
  assert.equal(prioritizeWindowRecoveryMeshBuild(owner), station);
  assert.deepEqual(owner._meshBuildQueue, [2, 8]);
  owner._meshBuildQueue.reverse();
  assert.equal(prioritizeWindowRecoveryMeshBuild(owner), station);
  assert.deepEqual(owner._meshBuildQueue, [2, 8]);
  state.entities.set(2, { ...station, occupantGeneration: 3 });
  assert.equal(prioritizeWindowRecoveryMeshBuild(owner), null);
  state.entities.set(2, station);
  world.enterSerial++;
  assert.equal(prioritizeWindowRecoveryMeshBuild(owner), null);
  world.enterSerial--;
  const attempted = [];
  owner.vf = { build(entity) { attempted.push(entity); return null; } };
  for (const _ of render._drainMeshBuildQueueSteps.call(owner, 1)) { /* consume the paced slices */ }
  assert.deepEqual(attempted, [station], 'the ordinary drain attempts the exact station despite a late frame');
});

test('covered recovery publishes an exact ready sector boundary through its existing owner', () => {
  const station = { id: 2, type: 'station', homeSectorId: 'helios', occupantGeneration: 7 };
  const state = { mode: 'flight', world: { currentSectorId: 'helios', enterSerial: 4 },
    render: { workerPictureRecovering: true }, entities: new Map([[2, station]]) };
  const record = { entity: station, state: SECTOR_BOUNDARY_PREPARATION_STATE.preparing };
  const published = [];
  const owner = {
    state, renderer: { properties: {} }, _meshes: new Map(),
    _sectorBoundaryPreparations: {
      has: id => id === 2, get: () => record,
      publishIfReady(prepared) {
        published.push(prepared);
        return prepared.publishPromise = Promise.resolve(true);
      },
    },
  };
  refreshWindowRecoveryMeshScope(owner, [{ kind: 'place', id: '2', metadata: { id: 2 } }]);
  assert.equal(prioritizeWindowRecoveryMeshBuild(owner), null, 'the prewarm owns the pending mesh');
  assert.deepEqual(published, []);
  record.state = SECTOR_BOUNDARY_PREPARATION_STATE.ready;
  record.entity = { ...station, occupantGeneration: 6 };
  prioritizeWindowRecoveryMeshBuild(owner);
  assert.deepEqual(published, [], 'a different life cannot use this recovery requirement');
  record.entity = station;
  prioritizeWindowRecoveryMeshBuild(owner);
  prioritizeWindowRecoveryMeshBuild(owner);
  assert.deepEqual(published, [record]);
});

test('only the current required bound root can claim covered compile priority', () => {
  const wasp = { id: 574, occupantGeneration: 64 };
  const boundary = { userData: { presentationOccupantGeneration: 64 } };
  const owner = {
    state: { mode: 'flight', world: { currentSectorId: 'helios', enterSerial: 4 },
      render: { workerPictureRecovering: true }, entities: new Map([[574, wasp]]) },
    renderer: { properties: {} }, _meshes: new Map([[574, boundary]]),
  };
  refreshWindowRecoveryMeshScope(owner, [{ metadata: { id: 574 } }]);
  assert.equal(isWindowRecoveryAuthoredBlocker(owner, wasp, boundary), true);
  assert.equal(isWindowRecoveryAuthoredBlocker(owner, wasp, { ...boundary }), false);
  assert.equal(isWindowRecoveryAuthoredBlocker(owner, { ...wasp }, boundary), false);
  owner.state.world.enterSerial++;
  assert.equal(isWindowRecoveryAuthoredBlocker(owner, wasp, boundary), false);
});

test('generationless authored dressing needs an exact current presentation binding', () => {
  const root = { userData: { kind: 'place', presentationEntityId: 128, presentationEntityType: 'fx' } };
  const entity = { id: 128, type: 'fx', dressingResident: true, mesh: root };
  const entities = new Map([[128, entity]]);
  const meshes = new Map([[128, root]]);
  const world = {
    getSlotForEntityId: () => 0, alive: [1], doomed: [0], entityIds: [128],
    entityRefs: [entity], boundEntityRefs: [entity], meshRefs: [root],
  };
  const renderState = { workerPictureRecovering: true };
  const state = { mode: 'flight', entities, render: renderState };
  const renderer = {};
  const scope = { state, render: renderState, cookFacade: entity, cookRoot: root,
    requiredRows: new Map([[128, { facade: entity }]]) };
  const owner = { state, renderer, _windowRecoveryWaitScope: scope, _meshes: meshes, _presentationWorld: world };
  const wait = { currentLife: null, ownerLife: null };
  const waitOwns = (facade, mesh) => windowRecoveryCookMatches(wait, scope, state, undefined, mesh, facade, owner);
  assert.equal(windowRecoveryOwnedRoot(owner, entity), root);
  assert.equal(waitOwns(entity, root), true);
  const pending = Promise.resolve();
  root.userData.authoredAssetState = 'compiling-pipelines';
  root.userData.authoredUpgradePromise = pending;
  assert.equal(windowRecoveryPendingCook(root, entity, waitOwns(entity, root)), null, 'ambient compile still renders');
  root.userData.authoredRecoveryGpuLeg = 'urgent-pipeline';
  assert.equal(windowRecoveryPendingCook(root, entity, waitOwns(entity, root)), pending);
  const replacement = { ...entity };
  entities.set(128, replacement);
  assert.equal(windowRecoveryOwnedRoot(owner, entity), null);
  assert.equal(windowRecoveryOwnedRoot(owner, replacement), null);
  world.entityRefs[0] = world.boundEntityRefs[0] = replacement;
  scope.requiredRows.set(128, { facade: replacement });
  assert.equal(windowRecoveryOwnedRoot(owner, replacement), root);
  assert.equal(waitOwns(replacement, root), false, 'a fresh binding does not inherit the previous draw hold');
  entities.set(128, entity);
  world.entityRefs[0] = world.boundEntityRefs[0] = entity;
  meshes.set(128, { ...root });
  assert.equal(windowRecoveryOwnedRoot(owner, entity), null);
  meshes.set(128, root);
  entity.dressingResident = false;
  assert.equal(windowRecoveryOwnedRoot(owner, entity), null);
});

test('covered recovery requests the same-life authored cook before paint', async () => {
  const entity = { id: 1, occupantGeneration: 7 };
  const renderer = {};
  const scene = {};
  const state = { mode: 'flight', render: {}, entities: new Map([[1, entity]]), world: { currentSectorId: 'helios' } };
  let requests = 0;
  const root = { parent: scene, children: [], userData: {
    presentationOccupantGeneration: 7,
    authoredAssetState: 'awaiting-authored-admission',
    requestAuthoredUpgrade(gpu, target, options) {
      assert.equal(gpu, renderer);
      assert.equal(target, scene);
      assert.deepEqual(options, { admissionVisible: true, sectorId: 'helios' });
      requests++;
      this.authoredAssetState = 'loading';
    },
  } };
  root.userData.requestAuthoredUpgrade = root.userData.requestAuthoredUpgrade.bind(root.userData);
  const owner = { state, renderer, scene, _meshes: new Map([[1, root]]) };
  assert.equal(requestWindowRecoveryAuthoredUpgrade(owner, entity), null);
  state.render.workerPictureRecovering = true;
  root.userData.presentationOccupantGeneration = 8;
  assert.equal(requestWindowRecoveryAuthoredUpgrade(owner, entity), null);
  root.userData.presentationOccupantGeneration = 7;
  const pending = requestWindowRecoveryAuthoredUpgrade(owner, entity);
  assert.equal(requests, 1, 'the request has started before any paint');
  assert.equal(requestWindowRecoveryAuthoredUpgrade(owner, entity), null);
  await pending;
});

test('covered recovery schedules every required life before the first blocker clears', () => {
  const renderer = {};
  const scene = {};
  const player = { id: 1, occupantGeneration: 7 };
  const wasp = { id: 574, occupantGeneration: 64 };
  const reused = { id: 575, occupantGeneration: 31 };
  const queued = [];
  const entities = new Map([player, wasp, reused].map(entity => [entity.id, entity]));
  const state = { mode: 'flight', render: { workerPictureRecovering: true }, entities };
  const root = (id, presentationOccupantGeneration) => ({ parent: scene, children: [], userData: {
    presentationOccupantGeneration,
    authoredAssetState: 'awaiting-authored-admission',
    requestAuthoredUpgrade() {
      queued.push(id);
    },
  } });
  const playerRoot = root(player.id, player.occupantGeneration);
  const waspRoot = root(wasp.id, wasp.occupantGeneration);
  const reusedRoot = root(reused.id, reused.occupantGeneration - 1);
  const meshes = new Map([[player.id, playerRoot], [wasp.id, waspRoot], [reused.id, reusedRoot]]);
  requestWindowRecoveryAuthoredBlockers({ state, renderer, scene, _meshes: meshes }, [
    { metadata: { id: player.id } }, { id: wasp.id }, { id: reused.id },
  ]);
  assert.deepEqual(queued, [player.id, wasp.id]);
  assert.equal(playerRoot.userData.authoredAssetState, 'awaiting-authored-admission');
});

test('covered recovery cook cannot suppress draws for a reused id or a different scope', () => {
  const world = { currentSectorId: 'helios', enterSerial: 4 };
  const render = { admissionRunGeneration: 2 };
  const state = { render, world };
  const context = {};
  const scope = { state, render, world, context, sectorId: 'helios', enterSerial: 4, admission: 2 };
  const wait = { currentLife: 7, ownerLife: 7 };
  const matches = (life, gpu = context) => windowRecoveryCookMatches(wait, scope, state, gpu,
    { userData: { presentationOccupantGeneration: life } }, { id: 1, occupantGeneration: life });
  assert.equal(matches(7), true);
  assert.equal(matches(8), false);
  assert.equal(matches(7, {}), false);
  render.admissionRunGeneration++;
  assert.equal(matches(7), false);
  render.admissionRunGeneration--;
  world.enterSerial++;
  assert.equal(matches(7), false);
  world.enterSerial--;
  state.world = { ...world };
  assert.equal(matches(7), false);
});

test('covered recovery can idle full submits only while the same life is actively cooking', () => {
  const entity = { occupantGeneration: 7 };
  const pending = Promise.resolve();
  const userData = { presentationOccupantGeneration: 7, authoredUpgradePromise: pending };
  const root = { userData };
  for (const status of ['awaiting-authored-admission', 'compiling-pipelines', 'authored-prepared', 'authored']) {
    userData.authoredAssetState = status;
    assert.equal(windowRecoveryPendingCook(root, entity), null);
  }
  userData.authoredAssetState = 'loading';
  assert.equal(windowRecoveryPendingCook(root, entity), pending);
  assert.equal(windowRecoveryPendingCook(root, { occupantGeneration: 8 }), null);
  userData.authoredAssetState = 'compiling-pipelines';
  userData.authoredRecoveryGpuLeg = 'pipeline';
  assert.equal(windowRecoveryPendingCook(root, entity), null);
  userData.authoredRecoveryGpuLeg = 'urgent-pipeline';
  assert.equal(windowRecoveryPendingCook(root, entity), pending);
  userData.authoredRecoveryGpuLeg = 'residency';
  assert.equal(windowRecoveryPendingCook(root, entity), null);
  delete userData.authoredUpgradePromise;
  assert.equal(windowRecoveryPendingCook(root, entity), null);
});

test('recovery readiness reads the cooked presentation owner with a meshless player facade', () => {
  const player = { id: 1, type: 'ship', occupantGeneration: 7 };
  const state = { playerId: 1, entities: new Map([[1, player]]), mode: 'flight', render: {} };
  const root = { userData: { authoredAssetState: 'authored', presentationOccupantGeneration: 7 } };
  const options = {
    windowRecovery: true,
    rootForEntity: entity => entity?.occupantGeneration === root.userData.presentationOccupantGeneration
      ? root : null,
  };
  assert.equal(authoredCriticalVisualReadiness(state).ready, false);
  assert.equal(authoredCriticalVisualReadiness(state, options).ready, true);
  player.occupantGeneration++;
  assert.equal(authoredCriticalVisualReadiness(state, options).ready, false);
});

test('ordinary Continue readiness follows the accepted player root without a facade mesh', () => {
  const player = { id: 1, type: 'ship', occupantGeneration: 7 };
  const root = { userData: { authoredAssetState: 'authored', presentationOccupantGeneration: 7, combatActorEpoch: 3 } };
  const actor = { ...player, mesh: root };
  const combatActors = { active: true, epoch: 3, entities: new Map([[1, actor]]),
    owns: (id, life) => id === actor.id && life === actor.occupantGeneration };
  const state = { playerId: 1, entities: new Map([[1, player]]), mode: 'loading', render: { combatActors } };
  const owner = { state, _meshes: new Map([[1, root]]) };
  state.render.resolveAuthoredReadinessRoot = entity => openingAuthoredRoot(owner, entity);

  assert.equal(player.mesh, undefined);
  assert.equal(authoredCriticalVisualReadiness(state).pipelineReady, true);
  combatActors.epoch++;
  assert.equal(authoredCriticalVisualReadiness(state).pipelineReady, false, 'prior epoch root cannot satisfy staging');
  root.userData.combatActorEpoch = combatActors.epoch;
  player.occupantGeneration++;
  assert.equal(authoredCriticalVisualReadiness(state).ready, false, 'reused id cannot inherit the prior life');
});

test('ordinary Continue keeps the loading role for a mounted packet wreck on the runway', () => {
  const player = { id: 1, type: 'ship', pos: { x: 0, z: 0 }, mesh: { userData: { authoredAssetState: 'authored' } } };
  const wreck = { id: 2, type: 'wreck', pos: { x: 40, z: 0 }, occupantGeneration: 9 };
  const root = { userData: { authoredAssetState: 'loading', presentationOccupantGeneration: 9, combatActorEpoch: 4 } };
  const actor = { ...wreck, mesh: root };
  const combatActors = { active: true, epoch: 4, entities: new Map([[2, actor]]),
    owns: (id, life) => id === actor.id && life === actor.occupantGeneration };
  const state = { playerId: 1, entities: new Map([[1, player], [2, wreck]]), mode: 'loading', render: { combatActors } };
  const owner = { state, _meshes: new Map([[2, root]]) };
  state.render.resolveAuthoredReadinessRoot = entity => openingAuthoredRoot(owner, entity);

  assert.equal(authoredCriticalVisualReadiness(state).flightReadyBlockers.some(row => row.metadata?.id === 2), true);
  root.userData.authoredAssetState = 'authored';
  assert.equal(authoredCriticalVisualReadiness(state).ready, true);
  root.userData.authoredAssetState = 'loading';
  wreck.occupantGeneration++;
  assert.equal(authoredCriticalVisualReadiness(state).flightReadyBlockers.some(row => row.metadata?.id === 2), false);
});

test('native recovery color ignores empty roots, suppressed Line layers and other render passes', () => {
  const scene = { overrideMaterial: null };
  const camera = {};
  const target = {};
  const normal = {};
  let actualTarget = target;
  const admitProgram = () => true;
  const direct = (_camera, _scene, _geometry, _material, object, _group, admit) => {
    assert.equal(admit, admitProgram);
    if (!object.suppressed) renderer.info.render.calls++;
  };
  const renderer = { info: { render: { calls: 0 } }, renderBufferDirect: direct, getRenderTarget: () => actualTarget };
  const leaf = {};
  const cable = Array.from({ length: 4 }, () => ({ visible: true }));
  cable[3].suppressed = true;
  const color = { colorWrite: true };
  const draw = mesh => renderer.renderBufferDirect(camera, scene, {}, color, mesh, null, admitProgram);
  const observed = captureWindowRecoveryColor(renderer, scene, camera, target, () => {
    draw(leaf);
    for (const layer of cable) draw(layer);
    actualTarget = normal;
    renderer.info.render.calls = 0; // Three resets counters between render passes.
    cable[3].suppressed = false;
    draw(cable[3]);
    actualTarget = target;
    return true;
  });
  assert.equal(renderer.renderBufferDirect, direct);
  assert.equal(observed.drew, true);
  assert.equal(windowRecoveryRequiredColor([], observed.submitted), false, 'an empty visible root has no witness');
  assert.equal(windowRecoveryRequiredColor([leaf], observed.submitted), true);
  assert.equal(windowRecoveryLineSubmitted(observed.submitted, cable), false, 'normal draw cannot replace skipped Line color');
  const complete = captureWindowRecoveryColor(renderer, scene, camera, target, () => {
    for (const layer of cable) draw(layer);
    return true;
  });
  assert.equal(windowRecoveryLineSubmitted(complete.submitted, cable), true);
  cable[0].visible = false;
  assert.equal(windowRecoveryLineSubmitted(complete.submitted, cable), false, 'hidden at paint invalidates the current Line');
});

function createHarness({ adventureOpening = false, packetHandback = false, nativeFrameOwner = false, now = () => 1000 } = {}) {
  const document = { createElement: () => new Element(), body: null };
  class Element {
    ownerDocument = document;
    parentNode = null;
    children = [];
    id = '';

    get isConnected() { return this === document.body || Boolean(this.parentNode?.isConnected); }

    appendChild(child) {
      child.remove();
      child.parentNode = this;
      this.children.push(child);
    }

    removeAttribute(name) { delete this[name]; }

    remove() {
      const parent = this.parentNode;
      if (!parent) return;
      parent.children.splice(parent.children.indexOf(this), 1);
      this.parentNode = null;
    }

    replaceWith(node) {
      const parent = this.parentNode;
      assert.ok(parent);
      node.remove();
      parent.children[parent.children.indexOf(this)] = node;
      node.parentNode = parent;
      this.parentNode = null;
    }
  }

  const windowCanvas = new Element();
  windowCanvas.id = 'gl-canvas';
  windowCanvas.transferControlToOffscreen = () => {};
  const workerCanvas = new Element();
  workerCanvas.id = windowCanvas.id;
  document.body = new Element();
  document.body.appendChild(windowCanvas);
  const context = { getContextAttributes: () => ({ alpha: false }) };
  const render = {
    renderer: { domElement: windowCanvas, getContext: () => context,
      getSize: (target) => target.set(render.viewport.width, render.viewport.height),
      getPixelRatio: () => 1, capabilities: { isWebGL2: true }, shadowMap: { enabled: true } },
    viewport: { width: 800, height: 600 },
    _renderGraph: { options: {} },
  };
  const state = {
    mode: 'flight', timeScale: 1, render: { firstPlayableFrameAt: 1,
      authoredVisualReadiness: () => ({ ready: true, isCurrent: () => true }) },
    settings: { video: { renderGraph: true } },
    run: { kind: 'survival', arenaId: FOUNDRY_ARENA_ID, phase: 'active', retireToken: 1 },
  };
  const calls = { prepares: [], rebinds: [], releases: [], holds: [], arrivalHolds: [], paints: [],
    recoveryFailures: [], closes: 0, starts: 0, sources: [], handbacks: [] };
  const source = { lifecycleGeneration: 3, admissionGeneration: 7, close() {} };
  const arrivalSource = { ...source };
  const handbackSource = { ...source };
  const frame = { lifecycleGeneration: 3, committedPicture: { epoch: 5, admissionGeneration: 7 } };
  const workerReceipt = sequence => ({ presentationSequence: sequence, epoch: 5, coverageTick: sequence,
    admissionGeneration: 7, lifecycleGeneration: 3, cameraFrame: {}, submittedAtMs: 900 });
  const owner = {
    readyCanvas: workerCanvas,
    aimedPicture: null,
    get stagedPicture() { return this.aimedPicture; },
    async draw(sequence) { return { packetReceipt: workerReceipt(sequence) }; },
    async startFlight() {
      calls.starts++;
      this.aimedPicture = workerReceipt(2);
      return { packetReceipt: this.aimedPicture };
    },
    close() { calls.closes++; },
  };
  const route = createOrdinaryFlightPicture({
    state, render, adventureOpening, now, isPresentationActive: () => true,
    hostKind: nativeFrameOwner ? 'window-packet' : 'worker', driveFlightFromWindowFrame: nativeFrameOwner,
    bus: { emit(event, data) { assert.equal(event, 'render:canvas-replaced'); calls.rebinds.push(data); } },
    releaseControls: reason => calls.releases.push(reason),
    setRecoveryHold: held => calls.holds.push(held),
    setArrivalTimeHold: held => calls.arrivalHolds.push(held),
    afterWindowPaint: callback => calls.paints.push(callback),
    onRecoveryFailure: reason => calls.recoveryFailures.push(reason),
    simulationRunner: { openCombatPictureSource(options) {
      calls.sources.push(options);
      return options?.handback ? handbackSource : options?.arrival ? arrivalSource : source;
    } },
    prepare: options => new Promise(resolve => calls.prepares.push({ ...options, resolve })),
    prepareWindowHandback: packetHandback ? options => new Promise(resolve => calls.handbacks.push({ ...options, resolve })) : undefined,
  });

  async function stage() {
    assert.equal(route.select(frame), null);
    assert.equal(windowCanvas.parentNode, document.body);
    assert.equal(workerCanvas.isConnected, false);
    assert.equal(calls.prepares[0].canvas, windowCanvas);
    assert.equal(calls.prepares[0].packetSource, source);
    calls.prepares[0].resolve(owner);
    await setImmediate();
    assert.equal(route.select(frame), null);
    await setImmediate();
    assert.equal(calls.starts, 1);
    assert.equal(windowCanvas.parentNode, document.body);
    assert.equal(workerCanvas.isConnected, false);
  }

  return { document, route, render, state, windowCanvas, workerCanvas, calls, frame, owner, stage,
    workerReceipt, source, arrivalSource, handbackSource };
}

async function mountAdventureOpening({ now, packetHandback, nativeFrameOwner, windowViewport } = {}) {
  const h = createHarness({ adventureOpening: true, now, packetHandback, nativeFrameOwner });
  const { state, route, source, owner, calls, frame, render } = h;
  if (windowViewport) {
    const { width, height, pixelRatio } = windowViewport;
    render.viewport = {
      width: Math.floor(width * pixelRatio) / pixelRatio,
      height: Math.floor(height * pixelRatio) / pixelRatio,
    };
    render.renderer.getSize = target => target.set(width, height);
    render.renderer.getPixelRatio = () => pixelRatio;
  }
  state.run.kind = 'adventure';
  state.world = { currentSectorId: 'source', enterSerial: 2 };
  state.render.admissionRunGeneration = 7;
  state.render.workerOpening = 7;
  state.render.flightVeilHoldsSim = true;
  state.render.parkWindowGpu = async () => true;
  state.render.resumeWindowGpu = async () => true;
  source.primeOpening = async () => ({ epoch: 5, coverageTick: 1 });
  const opening = route.prepareOpening(() => true, frame.lifecycleGeneration);
  await setImmediate();
  calls.prepares[0].resolve(owner);
  assert.equal(await opening, true);
  delete state.render.workerOpening;
  state.render.flightVeilHoldsSim = false;
  return h;
}

test('packet viewport follows a parked window resize without restoring its backing', async () => {
  const windowViewport = { width: 577, height: 451, pixelRatio: 1.1 };
  const { state, route, frame, owner, windowCanvas, workerReceipt, calls } =
    await mountAdventureOpening({ windowViewport });
  try {
    assert.deepEqual(calls.prepares[0].viewport, windowViewport);
    windowCanvas.width = windowCanvas.height = 1;
    state.render.windowGpuParked = true;
    const parkedViewport = { width: 513, height: 401, pixelRatio: 0.9 };
    state.render.windowGpuParkedViewport = parkedViewport;
    const resizes = [];
    owner.resize = (viewport, revision) => { resizes.push({ viewport, revision }); return true; };
    owner.aimedPicture = workerReceipt(2);
    route.select(frame);
    assert.deepEqual(resizes, [{ viewport: parkedViewport, revision: 1 }]);
    assert.equal(windowCanvas.width, 1);
    assert.equal(windowCanvas.height, 1);
  } finally {
    route.close();
  }
});

test('the native frame owner applies current camera controls before choosing its receipt', async () => {
  const { state, route, frame, owner, calls, workerReceipt } = await mountAdventureOpening({ nativeFrameOwner: true });
  try {
    assert.equal(calls.prepares[0].driveFlightFromWindowFrame, true);
    owner.aimedPicture = workerReceipt(1);
    route.select(frame);
    await setImmediate();
    const order = [];
    state.camera = { zoom: 235 };
    state.render.cameraCtrl = { getFieldBuildState: () => ({ active: false, panX: 0, panZ: 0, zoomMult: 1 }) };
    state.timeScale = 0.9;
    owner.setCameraControls = controls => { order.push(['camera', controls.zoom]); return true; };
    owner.setFlightTimeScale = scale => { order.push(['scale', scale]); return true; };
    owner.serviceFrame = () => { order.push(['service']); owner.aimedPicture = workerReceipt(3); };
    assert.equal(route.select(frame).receipt.presentationSequence, 3);
    assert.deepEqual(order, [['camera', 235], ['scale', 0.9], ['service']]);
    owner.serviceFrame = () => calls.prepares[0].onDeclined('context-lost');
    assert.equal(route.select(frame), null);
    assert.equal(state.render.workerPicture, undefined);
  } finally {
    route.close();
  }
});

test('Chart opened during the native first request settles it under Chart cover before suspending', async () => {
  const { state, route, frame, owner, workerReceipt } = await mountAdventureOpening({ nativeFrameOwner: true });
  try {
    let serviced = 0;
    let releaseFirst;
    const scales = [];
    owner.startFlight = () => new Promise(resolve => { releaseFirst = resolve; });
    owner.setFlightTimeScale = (scale, suspend) => { scales.push([scale, suspend]); return true; };
    owner.aimedPicture = workerReceipt(1);
    owner.serviceFrame = () => {
      if (++serviced === 2) {
        owner.aimedPicture = workerReceipt(3);
        releaseFirst({ packetReceipt: owner.aimedPicture });
      }
    };
    route.select(frame);
    assert.equal(serviced, 1, 'first request still awaits an exact submission');
    state.ui = { screenStack: ['galaxyMap'] };
    assert.deepEqual(route.select(frame), { receipt: null });
    assert.equal(serviced, 2, 'the pending first request can finish behind the Chart');
    await setImmediate();
    assert.deepEqual(route.select(frame), { receipt: null });
    assert.deepEqual(scales, [[0, true]]);
    assert.equal(serviced, 2, 'the suspended live host has no pending frame to service');
    assert.equal(state.render.workerPicture.hostKind, 'window-packet');
  } finally {
    route.close();
  }
});

for (const transition of ['matching paint', 'stale paint', 'exit during preparation']) {
  test(`terminated worker hands back safely after ${transition}`, async () => {
    const { route, document, state, frame, owner, calls, windowCanvas, workerCanvas, workerReceipt,
      handbackSource } = await mountAdventureOpening({ packetHandback: true });
    const candidate = document.createElement('canvas');
    const prime = { epoch: 5, sequence: 17, coverageTick: 12, playerId: 9, playerGeneration: 4,
      sectorId: 'source', enterSerial: 2, gameplayCommit: 12, physicsCommit: 12 };
    const sample = { ...workerReceipt(1), ...prime,
      cameraFrame: { playerGeneration: 4, sectorId: 'source', enterSerial: 2 } };
    let resumedLegacy = false;
    let displayed = sample;
    const stalePaint = transition === 'stale paint';
    try {
      Object.assign(state, { tick: 11, playerId: 9, entities: new Map([[9, { occupantGeneration: 4 }]]) });
      state.render.windowGpuParked = true;
      state.render.resumeWindowGpu = async () => {
        resumedLegacy = true;
        state.render.windowGpuParked = false;
        return true;
      };
      owner.aimedPicture = workerReceipt(2);
      route.select(frame);
      await setImmediate();
      owner.aimedPicture = { ...workerReceipt(3), coverageTick: 10, cameraFrame: { playerGeneration: 4 } };
      route.select(frame);
      handbackSource.primeOpening = async () => prime;
      let finishTermination;
      calls.prepares[0].onRetiring(new Promise(resolve => { finishTermination = resolve; }));
      calls.prepares[0].onDeclined(stalePaint ? 'worker-picture-stale' : 'worker-failed');
      assert.deepEqual(calls.holds, [true]);
      assert.equal(calls.handbacks.length, 0);
      finishTermination(false);
      await setImmediate();
      assert.equal(workerCanvas.isConnected, false);
      assert.equal(state.timeScale, 1);
      assert.deepEqual(calls.sources.at(-1), { opening: true, handback: { kind: 'adventure', sectorId: 'source',
        enterSerial: 2, playerId: 9, playerGeneration: 4, minimumTick: 11, epoch: 5 } });
      const preparation = calls.handbacks[0];
      if (transition === 'exit during preparation') {
        preparation.signal.addEventListener('abort', () => preparation.resolve(null), { once: true });
        state.mode = 'menu';
        route.select(frame);
        await setImmediate();
        assert.equal(preparation.signal.aborted, true);
        assert.equal(resumedLegacy, true);
        assert.equal(windowCanvas.parentNode, document.body);
        assert.deepEqual(calls.holds, [true, false]);
        return;
      }
      const actualDraw = Promise.withResolvers();
      preparation.resolve({
        readyCanvas: candidate, get aimedPicture() { return displayed; },
        async draw(sequence, options) {
          assert.deepEqual(options, { timeScale: 0 });
          if (!stalePaint && sequence === 1) return null;
          actualDraw.resolve();
          return { packetReceipt: sample };
        },
        close() {},
      });
      await actualDraw.promise;
      await setImmediate();
      assert.equal(candidate.parentNode, document.body);
      assert.deepEqual(calls.holds, [true]);
      assert.equal(state.render.workerPicture, undefined);
      if (stalePaint) displayed = { ...sample, sequence: sample.sequence - 1 };
      calls.paints.shift()();
      await setImmediate();
      if (stalePaint) {
        assert.equal(resumedLegacy, true);
        assert.equal(candidate.isConnected, false);
        assert.equal(windowCanvas.parentNode, document.body);
        assert.equal(state.render.workerPicture, undefined);
        assert.deepEqual(calls.holds, [true]);
      } else {
        assert.equal(resumedLegacy, false);
        assert.equal(candidate.parentNode, document.body);
        assert.equal(state.render.workerPicture.hostKind, 'window-packet');
        assert.deepEqual(calls.holds, [true, false]);
        assert.equal(state.render.workerPictureHandback.tick, 12);
        assert.equal(state.render.windowGpuParked, true);
      }
    } finally {
      route.close();
    }
  });
}

async function checkNativeSourceRenewal({ loseContextBeforePaint = false } = {}) {
  const { route, document, state, frame, owner, calls, source, windowCanvas, workerCanvas, workerReceipt,
    handbackSource } = await mountAdventureOpening({ nativeFrameOwner: true });
  const prime = { epoch: 5, sequence: 1, coverageTick: 12, playerId: 9, playerGeneration: 4,
    sectorId: 'source', enterSerial: 2, gameplayCommit: 12, physicsCommit: 12 };
  const sample = { ...workerReceipt(61), ...prime, cameraFrame: { playerGeneration: 4, sectorId: 'source', enterSerial: 2 } };
  let contextLost = false;
  let rebuilds = 0;
  const nativeContext = { isContextLost: () => contextLost };
  workerCanvas.getContext = type => type === 'webgl2' ? nativeContext : null;
  try {
    Object.assign(state, { tick: 11, playerId: 9, entities: new Map([[9, { occupantGeneration: 4 }]]) });
    state.render.windowGpuParked = true;
    state.render.resumeWindowGpu = async () => {
      rebuilds++;
      assert.equal(contextLost, true, 'only the lost context requires a rebuild');
      return false;
    };
    owner.aimedPicture = workerReceipt(2);
    route.select(frame);
    await setImmediate();
    owner.aimedPicture = { ...workerReceipt(3), coverageTick: 10, cameraFrame: { playerGeneration: 4 } };
    route.select(frame);
    handbackSource.primeOpening = async () => prime;
    handbackSource.token = 19;
    owner.renewSource = async source => {
      assert.equal(source, handbackSource);
      owner.aimedPicture = null;
      return 60;
    };
    owner.draw = async (sequence, options) => {
      assert.equal(sequence, 61);
      assert.deepEqual(options, { timeScale: 0 });
      owner.aimedPicture = sample;
      return { packetReceipt: sample };
    };

    if (loseContextBeforePaint) calls.prepares[0].onSourceLost('packet-coverage-stalled');
    else {
      source.detached = true;
      route.select(frame);
      assert.deepEqual(calls.releases, ['packet-source-detached']);
    }
    await setImmediate();
    assert.deepEqual(calls.holds, [true]);
    assert.equal(state.render.workerPicture, undefined);
    assert.equal(workerCanvas.parentNode, document.body);
    assert.notEqual(windowCanvas.parentNode, document.body);
    assert.equal(calls.prepares.length, 1);
    assert.equal(calls.closes, 0);
    assert.deepEqual(calls.sources.at(-1), { opening: true, handback: {
      kind: 'adventure', sectorId: 'source', enterSerial: 2, playerId: 9, playerGeneration: 4, minimumTick: 11, epoch: 5,
    } });

    contextLost = loseContextBeforePaint;
    calls.paints.shift()();
    await setImmediate();
    if (loseContextBeforePaint) {
      assert.deepEqual(calls.holds, [true]);
      assert.equal(state.render.workerPicture, undefined);
      assert.equal(state.render.workerPictureHandback, undefined);
      assert.equal(rebuilds, 1);
      return;
    }
    assert.deepEqual(calls.holds, [true, false]);
    assert.equal(state.render.workerPicture.receipt, sample);
    assert.deepEqual(state.render.workerPictureHandback, {
      epoch: 5, tick: 12, sequence: 1, hostKind: 'window-packet', retainedContext: true, sourceToken: 19,
    });
    assert.equal(calls.rebinds.length, 1, 'the original mount is the only canvas replacement');
    assert.equal(calls.closes, 0);
    assert.equal(calls.starts, 1);
    route.select(frame);
    await setImmediate();
    assert.equal(calls.starts, 2, 'the replacement source restarts live drawing');
  } finally {
    route.close();
  }
}

test('an explicitly detached native source renews immediately and uncovers only after same-canvas paint',
  () => checkNativeSourceRenewal());

test('native source renewal keeps recovery held when WebGL is lost before paint and before notification',
  () => checkNativeSourceRenewal({ loseContextBeforePaint: true }));

test('an unavailable held Continue picture leaves the window GPU live for the original save', async () => {
  const { state, route, frame, source, calls, workerCanvas, windowCanvas } = createHarness({ adventureOpening: true });
  state.run.kind = 'adventure';
  state.world = { currentSectorId: 'source', enterSerial: 2 };
  const restore = { admission: 7, picture: { tick: 120 } };
  Object.assign(state.render, {
    admissionRunGeneration: 7, workerOpening: 7, flightVeilHoldsSim: true, continueAdmission: restore,
    parkWindowGpu: () => assert.fail('Keep window graphics live until the authority supplies the saved picture'),
    resumeWindowGpu: () => assert.fail('A rejected picture never parked the window'),
  });
  source.primeOpening = async () => {
    source.openingFailure = 'restore-sample-unavailable';
    return null;
  };
  assert.equal(await route.prepareOpening(() => true, frame.lifecycleGeneration, restore), false);
  assert.deepEqual(calls.sources, [{ opening: true, restore: restore.picture }]);
  assert.equal(calls.prepares.length, 0);
  assert.equal(state.render.continueAdmission, restore);
  assert.equal(state.render.workerPictureStatus.reason, 'restore-sample-unavailable');
  assert.equal(workerCanvas.isConnected, false);
  assert.equal(windowCanvas.isConnected, true);
  route.close();
});

test('closing the Chart waits for a fresh worker picture after a long pause', async () => {
  let now = 1000;
  const { state, route, frame, owner, workerReceipt, calls } = await mountAdventureOpening({ now: () => now });
  const scales = [];
  owner.setFlightTimeScale = (scale, suspendPresentation) => { scales.push([scale, suspendPresentation]); return true; };
  try {
    owner.aimedPicture = workerReceipt(1);
    route.select(frame);
    await setImmediate();
    assert.equal(calls.starts, 1);
    state.ui = { screenStack: ['galaxyMap'] };
    assert.deepEqual(route.select(frame), { receipt: null });
    now += 2000;
    assert.deepEqual(route.select(frame), { receipt: null });
    state.ui.screenStack.length = 0;
    assert.deepEqual(route.select(frame), { receipt: null });
    assert.equal(state.render.workerPictureStatus.status, 'worker');
    assert.deepEqual(scales, [[0, true], [1, false]]);
    now += 16;
    owner.aimedPicture = { ...workerReceipt(3), submittedAtMs: now };
    assert.equal(route.select(frame).receipt.presentationSequence, 3);
  } finally {
    route.close();
  }
});

test('a hard Adventure arrival waits for old GPU retirement and mounts the exact destination', async () => {
  const h = await mountAdventureOpening();
  const { state, route, arrivalSource, owner, calls, frame, windowCanvas, workerCanvas, document } = h;
  state.render.resumeWindowGpu = () => assert.fail('window GPU wakes during worker handoff');
  const retiring = Promise.withResolvers();
  calls.prepares[0].onRetiring(retiring.promise);
  calls.prepares[0].onDeclined('packet-source-epoch-changed');
  assert.deepEqual(route.select(frame), { receipt: null });
  const destination = { sectorId: 'destination', enterSerial: 3, minimumTick: 42 };
  state.world.currentSectorId = destination.sectorId;
  state.world.enterSerial = destination.enterSerial;
  arrivalSource.primeOpening = async () => ({
    epoch: 6, coverageTick: 42, playerId: 1, playerGeneration: 8,
    sectorId: destination.sectorId, enterSerial: destination.enterSerial,
  });
  const arrived = route.prepareArrival(destination, frame.lifecycleGeneration);
  try {
    await setImmediate();
    assert.deepEqual(calls.arrivalHolds, [true]);
    assert.equal(calls.prepares.length, 1);
    assert.equal(workerCanvas.isConnected, true);
    retiring.resolve(true);
    await setImmediate();
    assert.deepEqual(calls.sources[1], { opening: true, arrival: destination });
    const readyCanvas = document.createElement('canvas');
    let draws = 0;
    calls.prepares[1].resolve({
      ...owner, readyCanvas,
      async draw(sequence, { timeScale }) {
        assert.equal(timeScale, 0);
        assert.equal(workerCanvas.isConnected, true);
        const receipt = { ...h.workerReceipt(sequence), epoch: 6, coverageTick: 42, playerId: 1,
          cameraFrame: { playerGeneration: 8, sectorId: destination.sectorId, enterSerial: ++draws === 1 ? 2 : 3 } };
        this.aimedPicture = receipt;
        return { packetReceipt: receipt };
      },
    });
    assert.equal(await arrived, true);
    assert.equal(draws, 2);
    assert.deepEqual(calls.holds, [true, false]);
    assert.deepEqual(calls.arrivalHolds, [true, false]);
    assert.equal(workerCanvas.isConnected, false);
    assert.equal(document.body.children[0], readyCanvas);
    assert.equal(readyCanvas.id, 'gl-canvas');
    assert.equal(document.body.children[1].children[0], windowCanvas);
  } finally {
    route.close();
  }
});

test('a newer arrival waits for one window restore when the outgoing GPU cannot acknowledge retirement', async () => {
  const { state, route, calls, frame, windowCanvas, workerCanvas, document } = await mountAdventureOpening();
  const retiring = Promise.withResolvers();
  const restoring = Promise.withResolvers();
  let resumes = 0;
  document.visibilityState = 'hidden';
  document.defaultView = { requestAnimationFrame() { assert.fail('hidden recovery cannot wait on paint'); } };
  state.render.resumeWindowGpu = () => {
    assert.equal(workerCanvas.parentNode, null, 'retired canvas is disconnected before allocation');
    assert.deepEqual(calls.holds, [true]);
    resumes++;
    return restoring.promise;
  };
  calls.prepares[0].onRetiring(retiring.promise);
  const arrive = (sectorId, enterSerial) => {
    state.world = { currentSectorId: sectorId, enterSerial };
    return route.prepareArrival({ sectorId, enterSerial, minimumTick: 42 }, frame.lifecycleGeneration);
  };
  try {
    const obsolete = arrive('first', 3);
    const latest = arrive('next', 4);
    let latestSettled = false;
    void latest.then(() => { latestSettled = true; });
    retiring.resolve(false);
    await setImmediate();
    assert.equal(latestSettled, false);
    assert.equal(resumes, 1);
    assert.equal(calls.sources.length, 1);
    assert.equal(document.body.children[0].hidden, true, 'an inert anchor preserves the exact position');
    assert.equal(workerCanvas.id, undefined);
    restoring.resolve(true);
    assert.deepEqual(await Promise.all([obsolete, latest]), [false, false]);
    assert.equal(document.body.children[0], windowCanvas);
    assert.deepEqual(calls.holds, [true]);
    state.render.worldSubmittedFrames = 1;
    route.recordWindowPicture();
    calls.paints.shift()();
    assert.deepEqual(calls.holds, [true, false]);
    assert.deepEqual(calls.arrivalHolds, [true, false]);
  } finally {
    route.close();
  }
});

test('held opening presents authority coverage before starting the live worker clock', async () => {
  const { route, state, render, frame, windowCanvas, workerCanvas, owner, calls, source, workerReceipt } = createHarness();
  state.render.admissionRunGeneration = 7;
  state.render.workerOpening = 7;
  state.render.flightVeilHoldsSim = true;
  state.render.firstPlayableFrameAt = null;
  let authoredReady = false;
  let authoredCurrent = true;
  let currentGlass = 1;
  state.render.authoredVisualReadiness = () => {
    const glass = currentGlass;
    return { ready: authoredReady, isCurrent: () => authoredCurrent && currentGlass === glass };
  };
  let finishParking;
  let finishResume;
  state.render.parkWindowGpu = () => new Promise(resolve => { finishParking = resolve; });
  state.render.resumeWindowGpu = () => new Promise(resolve => { finishResume = resolve; });
  state.run.phase = 'intro';
  state.timeScale = 0;
  delete render._renderGraph;
  source.primeOpening = async () => ({ epoch: 5, coverageTick: 1 });
  owner.draw = async (sequence, { timeScale }) => {
    assert.equal(timeScale, 0);
    owner.aimedPicture = workerReceipt(sequence);
    return { packetReceipt: owner.aimedPicture };
  };
  try {
    const preparing = route.prepareOpening(() => true, frame.lifecycleGeneration);
    assert.deepEqual(calls.sources, [{ opening: true }]);
    assert.equal(windowCanvas.isConnected, true);
    assert.equal(workerCanvas.isConnected, false);
    assert.equal(route.select(frame), null);
    await setImmediate();
    assert.equal(calls.prepares.length, 0);
    state.render.windowGpuParked = true;
    render.renderer.getContext().isContextLost = () => true;
    finishParking(true);
    await setImmediate();
    calls.prepares[0].resolve(owner);
    assert.equal(await preparing, true);
    assert.equal(state.render.workerOpeningPaints, 1);
    assert.equal(workerCanvas.isConnected, true);
    assert.equal(calls.starts, 0);
    assert.equal(route.select(frame).receipt.presentationSequence, 2);
    await setImmediate();
    state.render.flightVeilHoldsSim = false;
    state.timeScale = 1;
    route.select(frame);
    await setImmediate();
    assert.equal(calls.starts, 1);
    const resizes = [];
    owner.resize = (viewport, revision) => { resizes.push({ viewport, revision }); return true; };
    render.viewport.width += 16;
    route.select(frame);
    assert.deepEqual(resizes, [{ viewport: { width: 816, height: 600, pixelRatio: 1 }, revision: 1 }]);
    assert.equal(workerCanvas.isConnected, true);
    assert.deepEqual(calls.holds, []);
    owner.aimedPicture = { ...workerReceipt(3), viewportRevision: 1 };
    assert.equal(route.select(frame).receipt.viewportRevision, 1);
    let finishRetirement;
    calls.prepares[0].onRetiring(new Promise(resolve => { finishRetirement = resolve; }));
    calls.prepares[0].onDeclined('context-lost');
    await setImmediate();
    route.recordWindowPicture();
    assert.equal(workerCanvas.isConnected, true);
    assert.deepEqual(calls.holds, [true]);
    assert.equal(finishResume, undefined);
    finishRetirement(true);
    await setImmediate();
    state.render.windowGpuParked = false;
    render.renderer.getContext().isContextLost = () => false;
    finishResume(true);
    await setImmediate();
    assert.equal(workerCanvas.isConnected, false);
    assert.equal(windowCanvas.parentNode.hidden, undefined);
    assert.equal(state.render.workerPictureGpuHandoffs.at(-1).windowRebuildSucceeded, true);
    assert.deepEqual(calls.holds, [true]);
    assert.equal(calls.rebinds.length, 1, 'attachment stays covered and does not rebind controls');
    route.recordWindowPicture();
    assert.equal(calls.paints.length, 0, 'the hidden canvas draw does not satisfy the attached proof');
    state.render.worldSubmittedFrames = 1;
    route.recordWindowPicture();
    assert.equal(calls.paints.length, 0, 'a completed frame with pending authored art cannot reveal');
    authoredReady = true;
    route.recordWindowPicture();
    assert.equal(calls.paints.length, 0, 'a settled package cannot retroactively qualify the prior draw');
    state.render.worldSubmittedFrames = 2;
    route.recordWindowPicture();
    assert.equal(calls.paints.length, 1);
    state.render.contextRecovery = { generation: 2 };
    calls.paints.shift()();
    assert.deepEqual(calls.holds, [true], 'the old context paint cannot release the cover or controls');
    route.select(frame);
    state.render.worldSubmittedFrames = 3;
    state.render.presentedContextGeneration = 2;
    route.recordWindowPicture();
    assert.equal(calls.paints.length, 1);
    authoredCurrent = false;
    calls.paints.shift()();
    assert.deepEqual(calls.holds, [true], 'authored life retired before paint cannot reveal');
    authoredCurrent = true;
    state.render.worldSubmittedFrames = 4;
    route.recordWindowPicture();
    assert.equal(calls.paints.length, 1);
    currentGlass++;
    calls.paints.shift()();
    assert.deepEqual(calls.holds, [true], 'a newly required glass life needs a fresh draw');
    state.render.worldSubmittedFrames = 5;
    route.recordWindowPicture();
    assert.equal(calls.paints.length, 1);
    calls.paints.shift()();
    assert.deepEqual(calls.holds, [true, false]);
  } finally {
    route.close();
  }
});

test('a rejected authority prime restores the window without waiting for picture preparation', { timeout: 2000 }, async () => {
  const { route, state, render, source, frame, calls, owner, windowCanvas, workerCanvas } = createHarness();
  Object.assign(state.render, {
    admissionRunGeneration: 7, workerOpening: 7, flightVeilHoldsSim: true,
    parkWindowGpu: async () => { state.render.windowGpuParked = true; return true; },
    resumeWindowGpu: async () => { state.render.windowGpuParked = false; return true; },
  });
  state.timeScale = 0;
  const prime = Promise.withResolvers();
  source.primeOpening = () => prime.promise;
  owner.draw = async () => assert.fail('an unprimed authority cannot draw the opening');
  const prepared = route.prepareOpening(() => true, frame.lifecycleGeneration);
  await setImmediate();
  assert.equal(calls.prepares[0].canvas, render.renderer.domElement);
  source.openingFailure = 'opening-sample-unavailable';
  prime.resolve(null);
  assert.equal(await prepared, false);
  assert.equal(state.render.workerPictureStatus.reason, 'opening-sample-unavailable');
  assert.equal(state.render.windowGpuParked, false);
  assert.equal(windowCanvas.isConnected, true);
  assert.equal(workerCanvas.isConnected, false);
  calls.prepares[0].resolve(owner);
  await setImmediate();
});

test('window GPU handoff distinguishes a false rebuild receipt from a rejected rebuild', async () => {
  for (const reject of [false, true]) {
    const { route, state, calls, workerCanvas, windowCanvas, document } = await mountAdventureOpening();
    try {
      state.render.resumeWindowGpu = async () => {
        if (reject) throw new Error('context creation failed');
        return false;
      };
      calls.prepares[0].onDeclined('context-lost');
      await setImmediate();
      const handoff = state.render.workerPictureGpuHandoffs.at(-1);
      assert.ok(Number.isFinite(handoff.windowRebuildSettledAtMs));
      assert.equal(handoff.windowRebuildSucceeded, reject ? null : false);
      assert.equal(calls.recoveryFailures.length, 1);
      assert.equal(workerCanvas.isConnected, false);
      assert.deepEqual(calls.holds, [true]);
    } finally {
      route.close();
    }
    assert.equal(document.body.children[0], windowCanvas, 'close consumes the anchor after a failed rebuild');
    assert.equal(windowCanvas.id, 'gl-canvas');
    assert.equal(document.body.children.length, 1);
  }
});

test('ordinary flight mounts only after worker coverage and returns the actual fresh receipt', async () => {
  const { document, route, state, windowCanvas, workerCanvas, frame, owner, stage, calls, workerReceipt } = createHarness();
  try {
    await stage();
    assert.equal(route.select(frame).receipt, owner.aimedPicture);
    assert.equal(workerCanvas.parentNode, document.body);
    assert.equal(workerCanvas.id, 'gl-canvas');
    assert.equal(windowCanvas.isConnected, true);
    assert.equal(windowCanvas.parentNode.hidden, true);
    assert.equal(windowCanvas.id, undefined);
    assert.deepEqual(calls.rebinds, [{ previousCanvas: windowCanvas, canvas: workerCanvas }]);
    assert.equal(state.render.workerPicture.receipt, owner.aimedPicture);
    assert.deepEqual(route.select(frame), { receipt: null });
    owner.aimedPicture = workerReceipt(3);
    assert.equal(route.select(frame).receipt, owner.aimedPicture);

    calls.prepares[0].onDeclined('context-lost');
    assert.deepEqual(calls.releases, ['context-lost']);
    assert.equal(state.render.workerPictureRecovering, true);
    assert.deepEqual(calls.holds, [true]);
    assert.equal(state.render.workerPicture, undefined);
    assert.equal(route.select(frame), null);
    assert.equal(workerCanvas.parentNode, document.body);
    assert.equal(calls.rebinds.length, 1);

    route.recordWindowPicture();
    assert.equal(state.render.workerPictureRecovering, undefined);
    assert.deepEqual(calls.holds, [true, false]);
    assert.equal(windowCanvas.parentNode, document.body);
    assert.equal(windowCanvas.id, 'gl-canvas');
    assert.equal(workerCanvas.isConnected, false);
    assert.deepEqual(calls.rebinds[1], { previousCanvas: workerCanvas, canvas: windowCanvas });
    assert.equal(route.select(frame), null);
    assert.equal(calls.prepares.length, 1);
    assert.equal(calls.closes, 1);
  } finally {
    route.close();
  }
});

test('the detached worker must cover the last window receipt and be fresh before replacing its canvas', async () => {
  const { route, windowCanvas, workerCanvas, frame, owner, stage, workerReceipt } = createHarness();
  try {
    await stage();
    route.recordWindowReceipt(workerReceipt(7));
    assert.equal(route.select(frame), null);
    assert.equal(windowCanvas.isConnected, true);
    assert.equal(workerCanvas.isConnected, false);
    owner.aimedPicture = { ...workerReceipt(8), submittedAtMs: 400 };
    assert.equal(route.select(frame), null);
    assert.equal(workerCanvas.isConnected, false);
    owner.aimedPicture = workerReceipt(9);
    assert.equal(route.select(frame)?.receipt, owner.aimedPicture);
  } finally {
    route.close();
  }
});

test('viewport changes hold worker fallback until the current legacy canvas submits', async () => {
  const { document, route, render, state, windowCanvas, workerCanvas, frame, stage, calls } = createHarness();
  try {
    await stage();
    assert.ok(route.select(frame).receipt);
    render.viewport.width++;
    assert.equal(route.select(frame), null);
    assert.deepEqual(calls.releases, ['scene-or-viewport-changed']);
    assert.equal(state.render.workerPictureRecovering, true);
    const replacement = document.createElement('canvas');
    windowCanvas.replaceWith(replacement);
    render.renderer.domElement = replacement;
    assert.equal(workerCanvas.parentNode, document.body);
    assert.equal(replacement.parentNode.hidden, true);

    route.recordWindowPicture();
    assert.equal(replacement.parentNode, document.body);
    assert.equal(replacement.id, 'gl-canvas');
    assert.equal(state.render.workerPictureRecovering, undefined);
    assert.deepEqual(calls.rebinds[1], { previousCanvas: workerCanvas, canvas: replacement });
    assert.deepEqual(document.body.children, [replacement]);
    assert.equal(calls.closes, 1);
  } finally {
    route.close();
  }
});

test('retiring an in-flight preparation closes a late owner and leaves the legacy canvas in place', async () => {
  const { document, route, state, windowCanvas, workerCanvas, frame, owner, calls } = createHarness();
  try {
    assert.equal(route.select(frame), null);
    const [preparation] = calls.prepares;
    route.retire('lifecycle-suspended');
    assert.equal(preparation.signal.aborted, true);
    preparation.resolve(owner);
    await setImmediate();

    assert.equal(calls.closes, 1);
    assert.equal(calls.starts, 0);
    assert.equal(route.select(frame), null);
    assert.equal(calls.prepares.length, 1);
    assert.deepEqual(calls.rebinds, []);
    assert.equal(state.render.workerPictureRecovering, undefined);
    assert.equal(windowCanvas.parentNode, document.body);
    assert.equal(workerCanvas.isConnected, false);
  } finally {
    route.close();
  }
});

test('a modal opening during worker recovery reclaims the legacy canvas without waiting for a parked draw', async () => {
  const { route, state, windowCanvas, workerCanvas, frame, stage, calls } = createHarness();
  try {
    await stage();
    assert.ok(route.select(frame).receipt);
    calls.prepares[0].onDeclined('context-lost');
    assert.equal(state.render.workerPictureRecovering, true);
    state.ui = { screenStack: ['pause'] };
    assert.equal(route.select(frame), null);
    assert.equal(state.render.workerPictureRecovering, undefined);
    assert.equal(workerCanvas.isConnected, false);
    assert.equal(windowCanvas.id, 'gl-canvas');
    assert.equal(calls.rebinds.at(-1).canvas, windowCanvas);
  } finally {
    route.close();
  }
});

test('Foundry trial edges survive a later generic observation and worker handback', async () => {
  let now = 1000;
  const { route, state, frame, stage, calls } = createHarness({ now: () => now });
  const events = [];
  state.render.observeWorkerPictureStatus = event => events.push(event);
  try {
    await stage();
    assert.ok(route.select(frame).receipt);
    const { onObservation, onDeclined } = calls.prepares[0];
    const send = (stage, details) => onObservation({ stage, details });
    const start = { phase: 'start', attempt: 1, tick: 221, status: 'preparing' };
    const terminal = { phase: 'terminal', attempt: 1, tick: 221,
      status: 'cancelled', reason: 'source-root-left' };
    send('roster-rigid-batch-trial', start);
    now = 1100;
    send('roster-rigid-batch-trial', terminal);
    now = 1200;
    send('roster-color-missing', { sequence: 10, geometrySubmitted: false, weaponsSubmitted: true });
    send('roster-rigid-batch-direct-retry', { attempt: 1, sequence: 10, tick: 228 });
    send('roster-actor-root-ready', { id: 813 });
    assert.equal(state.render.workerPictureStatus.status, 'worker');
    assert.deepEqual(events.find(event => event.status === 'rigid-batch-started').rigidBatchCoverage,
      { started: { ...start, observedAtMs: 1000 } });
    onDeclined('worker-failed');
    const handback = events.at(-1);
    assert.equal(handback.status, 'recovering');
    assert.equal(handback.observation.stage, 'roster-actor-root-ready');
    assert.deepEqual(handback.lastRequiredDrawFailure, {
      sequence: 10, geometrySubmitted: false, weaponsSubmitted: true, observedAtMs: 1200,
    });
    assert.deepEqual(handback.rigidBatchCoverage, {
      started: { ...start, observedAtMs: 1000 },
      trial: { ...terminal, observedAtMs: 1100 },
      directRetry: { attempt: 1, sequence: 10, tick: 228, observedAtMs: 1200 },
    });
  } finally {
    route.close();
  }
});
