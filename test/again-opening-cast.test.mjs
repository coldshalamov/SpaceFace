// Swarm Again rebuilds the same arena, so the new run reissues the numeric ids (player 1, the same
// wasp ids) the finished opening's roots are still keyed by. Both openings here run the renderer's
// own staging (stageOpeningMeshes with the enqueue the live admission passes, openingCastEnqueue)
// through the renderer's real build drain and destroyed-mesh owner, and the readiness resolver
// (openingAuthoredRoot) must find each new occupant's own root. Only the factory and the
// presentation world are stand-ins; the binder writes the identity stamp the live binder writes.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { getLoadSession } from '../src/core/loadSession.js';
import { createOpeningLoadingAdmission } from '../src/render/pipelineReadiness.js';
import { render, openingCastEnqueue, openingAuthoredRoot } from '../src/render/renderer.js';
import { stageOpeningMeshes } from '../src/render/openingAdmission.js';

function ship(id, occupantGeneration, extra = {}) {
  return { id, type: 'ship', alive: true, occupantGeneration, pos: { x: id % 50, z: 0 }, rot: 0, radius: 6,
    data: { defId: id === 1 ? 'ship_kestrel' : 'ship_wasp' }, ...extra };
}

function arena() {
  const entities = new Map();
  const state = { mode: 'loading', simTime: 0, playerId: 1, entities, entityList: [], render: {},
    world: { enterSerial: 1, currentSectorId: 'swarm_foundry' } };
  const built = [];
  const owner = {
    state, scene: new THREE.Scene(), _meshBuildQueue: [], _meshBuildQueueHead: 0,
    _meshBuildQueuedIds: new Set(), _meshes: new Map(), _meshesVersion: 0, _despawnDisposeQueue: [],
    _frameMembrane: { toLocal: pos => pos }, _syncShadowCasterPolicyChecked() {},
    _queueAssetResidencyDiagnosticsPublish() {},
    _presentationWorld: { handleForEntityId: () => null },
    // The identity the live binder stamps on every root it binds (_bindPresentationMesh).
    _bindPresentationMesh(entity, mesh) {
      mesh.userData.presentationEntityId = entity.id;
      mesh.userData.presentationEntityType = entity.type;
      mesh.userData.presentationOccupantGeneration = entity.occupantGeneration ?? null;
      return true;
    },
    _unbindPresentationMesh: render._unbindPresentationMesh,
    _detachDestroyedEntityMesh: render._detachDestroyedEntityMesh,
    _drainMeshBuildQueueSteps: render._drainMeshBuildQueueSteps,
    vf: { build(entity) { built.push(entity.id); return new THREE.Group(); } },
  };
  return { state, owner, built };
}

// One opening as the live admission runs it: the cohort snapshots the cast, then staging builds it.
async function open(owner, cast) {
  const { state } = owner;
  state.entities.clear();
  state.entityList.length = 0;
  for (const entity of cast) { state.entities.set(entity.id, entity); state.entityList.push(entity); }
  const cohort = createOpeningLoadingAdmission({ entities: state.entityList, isRequired: () => true });
  getLoadSession(owner).opening.loadingAdmission = cohort;
  const entities = cohort.entities();
  await stageOpeningMeshes(owner, entities, new Set(entities.map(e => e.id)), openingCastEnqueue(owner),
    () => {}, async () => {});
  return entities;
}

test('a second Swarm opening builds its own cast over the first opening\'s roots under the same ids', async () => {
  const { state, owner, built } = arena();
  const first = await open(owner, [ship(1, 10, { isPlayer: true }), ship(340, 11), ship(341, 12)]);
  assert.deepEqual(built, [1, 340, 341]);
  const firstRoots = first.map(e => openingAuthoredRoot(owner, e));
  for (const [i, entity] of first.entries()) {
    assert.ok(firstRoots[i], `first opening resolves a root for ${entity.id}`);
    assert.equal(firstRoots[i].parent, owner.scene);
  }

  // Again: the run ends and the keep-GPU path leaves those roots keyed by ids 1, 340 and 341.
  // The new run spawns new occupants under the same ids with newer occupant lives.
  built.length = 0;
  const again = await open(owner, [ship(1, 20, { isPlayer: true }), ship(340, 21), ship(341, 22)]);
  assert.deepEqual(built, [1, 340, 341], 'Again builds the whole new cast instead of skipping mounted ids');
  for (const [i, entity] of again.entries()) {
    const root = openingAuthoredRoot(owner, entity);
    assert.ok(root, `Again resolves a root for ${entity.id}`);
    assert.notEqual(root, firstRoots[i], `${entity.id} is not drawn on the previous occupant's root`);
    assert.equal(root.userData.presentationOccupantGeneration, entity.occupantGeneration);
    assert.equal(owner._meshes.get(entity.id), root);
    assert.equal(root.parent, owner.scene);
    assert.equal(firstRoots[i].parent, null, `the first opening's root for ${entity.id} left the scene`);
    assert.ok(owner._despawnDisposeQueue.includes(firstRoots[i]), 'the old root rides the bounded dispose queue');
  }
  assert.equal(state.entities.get(1), again[0]);
});

test('a root that already belongs to its occupant is kept, not rebuilt', async () => {
  const { owner, built } = arena();
  const station = ship(500, 30);
  await open(owner, [ship(1, 10, { isPlayer: true }), station]);
  const kept = owner._meshes.get(500);
  built.length = 0;
  // Same occupant (same life) carried into the next opening, while the player is new.
  await open(owner, [ship(1, 40, { isPlayer: true }), station]);
  assert.deepEqual(built, [1]);
  assert.equal(owner._meshes.get(500), kept);
  assert.equal(kept.parent, owner.scene);
});
