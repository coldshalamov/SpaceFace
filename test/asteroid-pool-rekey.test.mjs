import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import {
  asteroidInstanceMembership,
  createAsteroidInstancePool,
  registerAsteroidBaseLeaf,
  rekeyAsteroidInstanceEntity,
  releaseAsteroidInstancesForEntity,
  syncAsteroidInstancePool,
} from '../src/render/instanceLayer/instanceLayer.js';
import { makeEntity, stampOccupantGeneration } from '../src/core/entity.js';
import { createPersistentSubmitLanes, SUBMIT_LANE } from '../src/render/persistentSubmitLanes.js';
import { stampGeometryGpuResident } from '../src/render/residencyManager.js';
import { presentationMeshMatchesEntity, reattachResidentGpuMeshes, render, runWebGlContextRestoreRebuild } from '../src/render/renderer.js';

function makeCommonRock(id, variant, geometry, material) {
  const root = new THREE.Group();
  const leaf = new THREE.Mesh(geometry, material);
  leaf.userData.asteroidInstanceTypeId = 'ast_common_rock';
  leaf.userData.asteroidInstanceVariant = variant;
  root.userData.asteroidInstanceBody = leaf;
  root.add(leaf);
  return { entity: { id, type: 'asteroid', alive: true, pos: { x: 0, z: 0 } }, root, leaf };
}

function makeKeepGpuOwner(pool, meshes, entities) {
  return {
    _meshes: meshes,
    _asteroidInstancePool: pool,
    state: {
      mode: 'loading',
      entities: new Map(entities.map((e) => [e.id, e])),
      entityList: entities.slice(),
      world: {},
      sessionEntityIdRemap: new Map(),
    },
    rebound: [],
    _unbindPresentationMesh() {},
    _bindPresentationMesh(entity, mesh) { this.rebound.push([entity.id, mesh]); },
  };
}

test('keep-Gpu reattach rekeys the pool record onto the restored entity id', () => {
  const scene = new THREE.Scene();
  const pool = createAsteroidInstancePool(scene);
  const geometry = new THREE.IcosahedronGeometry(1, 2);
  const material = new THREE.MeshStandardMaterial();

  // A pooled common rock whose boundary is kept across the same-sector F9 recook.
  const rock = makeCommonRock(42, 0, geometry, material);
  rock.root.userData.sfStableEntityKey = 'wr:rock-1';
  scene.add(rock.root);
  assert.equal(registerAsteroidBaseLeaf(pool, rock.entity, rock.root), true);
  assert.equal(rock.leaf.userData.asteroidInstanceAdopted, true);

  // The restore reissues the entity under a fresh id; the kept mesh re-binds by stable key.
  const restored = {
    id: 7, type: 'asteroid', alive: true, pos: { x: 0, z: 0 },
    data: { worldRecordId: 'rock-1' },
  };
  const owner = makeKeepGpuOwner(pool, new Map([[42, rock.root]]), [restored]);

  assert.equal(reattachResidentGpuMeshes(owner), 1, 'the kept mesh reattaches to the restored entity');
  assert.equal(owner._meshes.get(7), rock.root);
  assert.equal(owner._meshes.has(42), false);

  // The D24 defect: the pool record used to stay keyed under the dead id, so every
  // releaseAsteroidInstancesForEntity missed and the record pinned the retained tree.
  assert.equal(pool.byEntity.has(42), false, 'no stranded record under the pre-restore id');
  const membership = asteroidInstanceMembership(pool, 7);
  assert.equal(membership.registered, true, 'pool record follows the reissued id');
  assert.equal(membership.sourceRootUuid, rock.root.uuid);
  assert.equal(membership.sourceLeafUuid, rock.leaf.uuid);
  assert.equal(pool.byEntity.get(7).record.entityId, 7, 'record entityId follows for instance-id resolution');

  // A later destroy/release under the live id actually frees the slot.
  assert.equal(releaseAsteroidInstancesForEntity(pool, 7), true, 'release by the new id hits');
  assert.equal(pool.byEntity.size, 0, 'the record no longer pins ownerRoot+leaf');
  assert.equal(rock.leaf.visible, true);
  assert.equal(rock.leaf.userData.asteroidInstanceAdopted, false);
});

test('rekeyed pool records satisfy the classified dirty check (no per-frame reclassify)', () => {
  const scene = new THREE.Scene();
  const pool = createAsteroidInstancePool(scene);
  const geometry = new THREE.IcosahedronGeometry(1, 2);
  const material = new THREE.MeshStandardMaterial();

  const rock = makeCommonRock(42, 1, geometry, material);
  rock.root.userData.sfStableEntityKey = 'wr:rock-2';
  scene.add(rock.root);
  registerAsteroidBaseLeaf(pool, rock.entity, rock.root);

  const restored = {
    id: 7, type: 'asteroid', alive: true, pos: { x: 0, z: 0 },
    data: { worldRecordId: 'rock-2' },
  };
  const owner = makeKeepGpuOwner(pool, new Map([[42, rock.root]]), [restored]);
  reattachResidentGpuMeshes(owner);

  // The frame classifier hands sync the live records; after the rekey the record resolves
  // under the live id, so an unchanged frame reuses the static submission instead of forcing
  // a full matrix reclassify (the D24 secondary defect).
  const frame = [{ id: 7, mesh: rock.root, renderDirty: false }];
  const first = syncAsteroidInstancePool(pool, { records: frame });
  assert.equal(first.submitted, 1, 'the rekeyed rock still submits through its kept leaf');
  const second = syncAsteroidInstancePool(pool, { records: frame });
  assert.equal(second.matrixEvaluations, 0, 'classified records match — static submission reused');
  assert.equal(second.matrixUploads, 0);
  assert.equal(second.matrixReuses, 1, 'the visible batch is reused, not re-evaluated');

  // Control: a record keyed by a dead id must still force the reclassify.
  const stale = [{ id: 42, mesh: rock.root, renderDirty: false }];
  const forced = syncAsteroidInstancePool(pool, { records: stale });
  assert.equal(forced.matrixEvaluations, 1, 'a dead-keyed record still triggers reclassification');
});

test('rekey is a no-op for absent, colliding, or same-id records', () => {
  const scene = new THREE.Scene();
  const pool = createAsteroidInstancePool(scene);
  const geometry = new THREE.IcosahedronGeometry(1, 2);
  const material = new THREE.MeshStandardMaterial();

  assert.equal(rekeyAsteroidInstanceEntity(pool, 1, 2), false, 'no record, no move');
  assert.equal(rekeyAsteroidInstanceEntity(null, 1, 2), false);

  const a = makeCommonRock(10, 0, geometry, material);
  const b = makeCommonRock(11, 0, geometry, material);
  registerAsteroidBaseLeaf(pool, a.entity, a.root);
  registerAsteroidBaseLeaf(pool, b.entity, b.root);

  assert.equal(rekeyAsteroidInstanceEntity(pool, 10, 10), false, 'same-id rekey is a no-op');
  assert.equal(rekeyAsteroidInstanceEntity(pool, 10, 11), false,
    'rekeying onto an owned id releases the orphan rather than clobbering the live record');
  assert.equal(pool.byEntity.has(10), false);
  assert.equal(pool.byEntity.has(11), true, 'the live record is untouched');
  assert.equal(pool.byEntity.get(11).record.leaf, b.leaf);
  assert.equal(a.leaf.userData.asteroidInstanceAdopted, false, 'orphan leaf un-adopts');
  assert.equal(b.leaf.userData.asteroidInstanceAdopted, true);
});

test('unbind releases the submit-lane slot even when the presentation handle is gone', () => {
  const lanes = createPersistentSubmitLanes();
  lanes.reserve(42, SUBMIT_LANE.OPAQUE);
  lanes.reserve(43, SUBMIT_LANE.OPAQUE);
  assert.equal(lanes.diagnostics().liveSlots, 2);

  const unbindCalls = [];
  const context = {
    state: { playerId: 1 },
    _livingHullPresentation: null,
    _presentationHandleScratch: {},
    _persistentSubmitLanes: lanes,
    _presentationWorld: {
      // Id 42's handle is already gone (save restore reissued ids); 43 still resolves.
      handleForEntityId: (id) => (id === 43 ? { slot: 3 } : null),
      unbindMesh: (handle, mesh) => { unbindCalls.push([handle.slot, mesh]); return true; },
    },
  };

  // The D24 defect: release sat behind the handle early-return, so a dead handle stranded
  // the lane reservation for the rest of the session.
  assert.equal(render._unbindPresentationMesh.call(context, 42, new THREE.Group()), false,
    'no handle means no world unbind');
  assert.equal(lanes.diagnostics().liveSlots, 1, 'the dead-handle slot is still released');
  assert.equal(lanes.release(42), false, 'slot 42 was actually freed, not just reported');

  assert.equal(render._unbindPresentationMesh.call(context, 43, null), true);
  assert.deepEqual(unbindCalls, [[3, null]], 'a live handle still unbinds normally');
  assert.equal(lanes.diagnostics().liveSlots, 0, 'both reservations released');
});

test('presentation bind restores mesh/view refs on a promoted same-id entity', () => {
  const bound = [];
  const context = {
    state: { playerId: 1 },
    _livingHullPresentation: null,
    _presentationHandleScratch: {},
    _persistentSubmitLanes: createPersistentSubmitLanes(),
    // The bind defers its pre-entry subtree freeze to the bounded cull-freeze queue (08f7d869e).
    _queueHiddenSubtreeFreeze: render._queueHiddenSubtreeFreeze,
    _presentationWorld: {
      handleForEntityId: (id) => ({ slot: id }),
      bindMesh: (handle, mesh, entity) => { bound.push({ handle, mesh, entity }); return true; },
    },
  };
  const warmedRoot = new THREE.Group();
  warmedRoot.userData.authoredAssetState = 'authored';

  const promoted = makeEntity({ id: 42, type: 'asteroid', pos: { x: 5, z: 0 }, radius: 8 });
  assert.equal(promoted.mesh, null);
  assert.equal(promoted.view, null);

  assert.equal(render._bindPresentationMesh.call(context, promoted, warmedRoot), true);
  assert.equal(promoted.mesh, warmedRoot, 'the already-warmed root is rebound as the same object');
  assert.equal(promoted.view && promoted.view.root, warmedRoot);
  assert.equal(Object.keys(promoted).includes('mesh'), false,
    'mesh stays on the non-enumerable render membrane');
  assert.equal(Object.keys(promoted).includes('view'), false);
  assert.equal(bound.length, 1);
  assert.equal(bound[0].entity, promoted, 'bindMesh receives the current same-id entity');
  assert.equal(bound[0].mesh, warmedRoot);
  assert.equal(warmedRoot.userData.authoredAssetState, 'authored',
    'binding must not reset the warm record state');
  assert.deepEqual(context._pendingHiddenFreeze, [warmedRoot],
    'the not-yet-visible root is queued for the deferred freeze, not frozen inside the bind');

  const keptView = { root: null, extra: 'keep' };
  const reissued = makeEntity({ id: 43, type: 'asteroid', pos: { x: 9, z: 0 }, radius: 3 });
  reissued.view = keptView;
  assert.equal(render._bindPresentationMesh.call(context, reissued, warmedRoot), true);
  assert.equal(reissued.view, keptView, 'an existing view object is updated, not replaced');
  assert.equal(reissued.view.root, warmedRoot);
});

test('a native recycled slot cannot rebind its predecessor mesh or disguise its lifetime', () => {
  const tokenState = { nextOccupantGeneration: 1 };
  const first = makeEntity({ id: 343, type: 'ship', data: {} });
  stampOccupantGeneration(tokenState, first);
  const mesh = new THREE.Group(), bound = [];
  const context = {
    state: { playerId: 1, mode: 'flight', entities: new Map([[343, first]]) },
    _livingHullPresentation: null, _presentationHandleScratch: {},
    _persistentSubmitLanes: createPersistentSubmitLanes(),
    _queueHiddenSubtreeFreeze: render._queueHiddenSubtreeFreeze,
    _presentationWorld: {
      handleForEntityId: id => ({ slot: id }),
      bindMesh: (handle, root, entity) => { bound.push(entity); return true; },
    },
  };
  assert.equal(render._bindPresentationMesh.call(context, first, mesh), true);
  const next = makeEntity({ id: 343, type: 'asteroid', data: {} });
  stampOccupantGeneration(tokenState, next);
  context.state.entities.set(343, next);
  assert.equal(render._bindPresentationMesh.call(context, next, mesh), false);
  assert.equal(next.mesh, null, 'the asteroid cannot inherit a ship boundary');
  assert.equal(mesh.userData.presentationOccupantGeneration, first.occupantGeneration);
  assert.equal(mesh.userData.presentationEntityType, 'ship');
  assert.equal(context._meshReconcileDirty, true, 'the residency owner releases the stale graph');
  assert.equal(bound.length, 1, 'no new world-slot binding was published');
  const successorShip = makeEntity({ id: 343, type: 'ship', data: {} });
  stampOccupantGeneration(tokenState, successorShip);
  assert.equal(presentationMeshMatchesEntity(successorShip, mesh, context.state), false,
    'the same hull type still needs its own native life');
});

test('stable semantic restore and loading-only actor remap retain the intended authored mesh', () => {
  const mesh = new THREE.Group();
  mesh.userData.presentationEntityId = 42;
  mesh.userData.presentationEntityType = 'asteroid';
  mesh.userData.presentationOccupantGeneration = 10;
  mesh.userData.sfStableEntityKey = 'wr:durable-rock';
  const restored = { id: 7, type: 'asteroid', occupantGeneration: 11,
    data: { worldRecordId: 'durable-rock' } };
  assert.equal(presentationMeshMatchesEntity(restored, mesh, { mode: 'loading' }), true);
  assert.equal(presentationMeshMatchesEntity({ ...restored, type: 'ship' }, mesh, { mode: 'loading' }), false);
  mesh.userData.sfStableEntityKey = null;
  mesh.userData.presentationEntityType = 'ship';
  const player = { id: 7, type: 'ship', occupantGeneration: 11, data: {} };
  const state = { mode: 'loading', sessionEntityIdRemap: new Map([['42', 7]]) };
  assert.equal(presentationMeshMatchesEntity(player, mesh, state), true);
  state.mode = 'flight';
  assert.equal(presentationMeshMatchesEntity(player, mesh, state), false,
    'a completed restore map cannot authorize a later ordinary birth');
});

test('replacement context rebuild retains the restaged field root for its dormant life and exact promotion', async () => {
  const scene = new THREE.Scene();
  const recovery = { generation: 0, losses: 1, simPaused: true };
  const combatActors = { active: true, epoch: 17, entities: new Map(), owns: (id, life) => (
    combatActors.entities.get(id)?.occupantGeneration === life
  ) };
  const state = {
    mode: 'flight', contextRestoreSeq: 8,
    world: { currentSectorId: 'ore', enterSerial: 4 },
    render: { contextRecovery: recovery, admissionRunGeneration: 9, combatActors },
    entities: new Map(),
  };
  const owner = Object.create(render);
  Object.assign(owner, {
    state, scene,
    renderer: { getContext: () => ({ isContextLost: () => false }) },
    _contextRecovery: recovery, _meshes: new Map(),
    _presentationWorld: { handleForEntityId: () => null, allocateEntity: () => null },
    _detachDestroyedEntityMesh(id, root) { this._meshes.delete(id); root.removeFromParent(); },
  });
  const mount = (id) => {
    const entity = { id, type: 'asteroid', alive: true, fieldResident: true, fieldRockLife: id, occupantGeneration: 20 };
    const root = new THREE.Group();
    const leaf = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
    root.add(leaf);
    scene.add(root);
    Object.assign(root.userData, {
      fieldRockOrigin: { life: id, sector: 'ore', enterSerial: 4, admission: 9, context: 8 },
      presentationEntityId: id, presentationEntityType: 'asteroid', presentationOccupantGeneration: 20,
      authoredAssetState: 'authored', authoredGeologySkin: true, sfAdmittedOnce: true,
      placeId: 'place_ore', placeTargetRadius: 32, geologyTypeId: 'ast_ore', geologyTint: null,
    });
    state.entities.set(id, entity);
    owner._meshes.set(id, root);
    return { entity, root, geometry: leaf.geometry };
  };
  const resident = mount(31);
  const cold = mount(32);
  const replacedLife = mount(33);
  const promotedDuringRestore = mount(34);
  const future = mount(35);
  future.root.userData.fieldRockOrigin.context = 11;
  const actor = {
    id: 31, type: 'asteroid', alive: true, occupantGeneration: 21,
    fieldRockSourceLife: 31, radius: 32, worldEpoch: 17,
    data: { typeId: 'ast_ore', placeId: 'place_ore', authoredGeologySkin: true },
  };
  const arrivingActor = { ...actor, id: 34, fieldRockSourceLife: 34 };
  assert.equal(presentationMeshMatchesEntity(resident.entity, resident.root, state), true);
  assert.equal(owner._canKeepPromotedFieldMesh(actor, resident.root), true);
  state.contextRestoreSeq++;
  recovery.forceNewContext = () => { state.contextRestoreSeq++; };
  const failed = await runWebGlContextRestoreRebuild(owner, recovery, async () => {
    throw new Error('failed native restore');
  });
  assert.equal(failed.forcedNewContext, true);
  assert.equal(state.contextRestoreSeq, 10);
  assert.equal(resident.root.userData.fieldRockOrigin.context, 8);
  const receipt = await runWebGlContextRestoreRebuild(owner, recovery, async () => {
    stampGeometryGpuResident(resident.geometry);
    stampGeometryGpuResident(replacedLife.geometry);
    stampGeometryGpuResident(promotedDuringRestore.geometry);
    stampGeometryGpuResident(future.geometry);
    combatActors.entities.set(arrivingActor.id, arrivingActor);
    state.entities.set(33, { ...replacedLife.entity, occupantGeneration: 22, fieldRockLife: 34 });
    return { method: 'live-scene-restore' };
  });
  assert.deepEqual(receipt, { ok: true, generation: 1 });
  assert.equal(recovery.awaitingWorldSubmit, 1);
  assert.equal(presentationMeshMatchesEntity(resident.entity, resident.root, state), true);
  assert.equal(cold.root.userData.fieldRockOrigin.context, 8, 'a missing upload cannot renew the root');
  assert.equal(replacedLife.root.userData.fieldRockOrigin.context, 8, 'a recycled id cannot renew the previous life');
  assert.equal(future.root.userData.fieldRockOrigin.context, 11, 'a future stamp cannot be renewed');
  assert.equal(owner._canKeepPromotedFieldMesh(arrivingActor, promotedDuringRestore.root), true);
  owner._ensureRepresentativeActor(actor);
  assert.equal(owner._meshes.get(31), resident.root);
  assert.equal(resident.root.parent, scene);
});
