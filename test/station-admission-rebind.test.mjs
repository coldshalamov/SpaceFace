import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import { createReadModel, applySpawnInfos } from '../src/sim/runtime/simReadModel.js';
import { PRESENTATION_ADMISSION, presentationAllowsPlayerFacingAction } from '../src/core/presentationAdmission.js';
import { presentationStatusWord } from '../src/data/entityInteractionProfiles.js';
import { bindAuthoredPartsRuntime, buildAuthoredStationArchetype, commitAuthoredPlaceBoundary } from '../src/render/partsLibrary.js';
import { render, reattachResidentGpuMeshes } from '../src/render/renderer.js';
import { RESIDENCY_HELD } from '../src/render/residencyManager.js';

const REFINERY_URL = 'assets/ships/release/parts/places/place_station_refinery.glb';
const REFINERY = 'place_station_refinery';

function workerRefinery() {
  const id = 2;
  const scene = new THREE.Scene();
  const mirror = createReadModel();
  const state = { mode: 'loading', entities: mirror.entities, render: { scene } };
  const spawn = (occupantGeneration, archetypeGlb = REFINERY) => {
    applySpawnInfos(mirror, [{ entityId: id, occupantGeneration, type: 'station', radius: 34,
      data: { stationId: 'station_ceres', archetypeGlb, name: 'Ceres Refinery' } }]);
    return state.entities.get(id);
  };
  return { id, scene, state, spawn };
}

async function publishRefinery(boundary, entity) {
  const root = new THREE.Group();
  root.userData.assetId = 'SF_PLACE_STATION_REFINERY';
  root.userData.sfAdmittedOnce = true;
  const armor = new THREE.Mesh(new THREE.BoxGeometry(4, 4, 4), new THREE.MeshStandardMaterial());
  armor.name = 'LOD0_Armor';
  root.add(armor);
  assert.equal(await commitAuthoredPlaceBoundary(boundary, boundary.children[0], {
    root, authoredParts: [REFINERY_URL], authoredSlots: { place: [REFINERY_URL] },
  }, (next) => { boundary.userData.hull = next; }, entity), true);
  assert.equal(armor.parent, root);
  assert.equal(root.parent, boundary);
}

function rendererOwner({ id, scene, state }, boundary) {
  return Object.assign(Object.create(render), {
    state, scene, _meshes: new Map([[id, boundary]]),
    _queueHiddenSubtreeFreeze() {},
    _presentationWorld: {
      handleForEntityId(entityId) { return { id: entityId }; },
      bindMesh() { return true; },
    },
  });
}

async function restoreRefinery({ archetype = REFINERY, flags = {}, bind = true, contextLost = false, mode = 'loading' } = {}) {
  const worker = workerRefinery();
  const { scene, state, spawn } = worker;
  const prior = spawn(101);
  const boundary = buildAuthoredStationArchetype(prior);
  scene.add(boundary);
  await publishRefinery(boundary, prior);
  assert.equal(prior.presentationAdmission, PRESENTATION_ADMISSION.ready);

  const owner = rendererOwner(worker, boundary);
  assert.equal(owner._bindPresentationMesh(prior, boundary), true);
  assert.equal(spawn(101), prior);
  assert.equal(prior.presentationAdmission, PRESENTATION_ADMISSION.ready);

  const entity = spawn(202, archetype);
  assert.notEqual(entity, prior);
  assert.equal(entity.presentationAdmission, PRESENTATION_ADMISSION.pending);
  Object.assign(boundary.userData, flags);
  owner._presentationWorld.bindMesh = () => bind;
  owner._contextLost = contextLost;
  state.mode = mode;
  assert.equal(reattachResidentGpuMeshes(owner), 1);
  assert.equal(entity.view.root, boundary);
  return { entity, boundary, state };
}

test('restoring Ceres keeps the admitted station appearance and approach gate in sync', async () => {
  const { entity, boundary, state } = await restoreRefinery();
  assert.equal(boundary.userData.authoredAssetState, 'authored');
  assert.equal(boundary.userData.sfAdmittedOnce, true);
  assert.equal(boundary.userData.presentationOccupantGeneration, 202);
  assert.equal(entity.presentationAdmission, PRESENTATION_ADMISSION.ready);
  assert.equal(presentationStatusWord(entity), null);
  assert.equal(presentationAllowsPlayerFacingAction(entity, state), true);
});

test('a station rebind stays pending until its matching root can draw', async () => {
  const blockedCases = [
    { archetype: 'place_station_trade_hub' },
    { flags: { authoredAssetState: 'authored-prepared' } },
    { flags: { sfAdmittedOnce: false } },
    { flags: { [RESIDENCY_HELD]: true } },
    { bind: false },
    { contextLost: true },
    { mode: 'flight' },
    { flags: { geometryPending: true } },
    { flags: { pipelinesPending: true } },
  ];
  for (const options of blockedCases) {
    const { entity, state, boundary } = await restoreRefinery(options);
    assert.equal(boundary.userData.sfAdmittedOnce, false, JSON.stringify(options));
    assert.equal(entity.presentationAdmission, PRESENTATION_ADMISSION.pending, JSON.stringify(options));
    assert.equal(presentationStatusWord(entity), 'Appearance loading');
    assert.equal(presentationAllowsPlayerFacingAction(entity, state), false);
  }
});

async function publishCapturedRefinery({ capturedLife = 2, capturedStationId = 'station_ceres', archetype = REFINERY, packetOwned = false } = {}) {
  const worker = workerRefinery();
  const { scene, state, spawn } = worker;
  const entity = spawn(2, archetype);
  const captured = { ...entity, occupantGeneration: capturedLife,
    data: { ...entity.data, stationId: capturedStationId, archetypeGlb: REFINERY } };
  if (packetOwned) {
    state.render.combatActors = { active: true, epoch: 1,
      entities: new Map([[captured.id, captured]]),
      owns: (id, life) => id === captured.id && life === captured.occupantGeneration };
  }
  const boundary = buildAuthoredStationArchetype(captured);
  const renderer = {};
  const unbindRuntime = bindAuthoredPartsRuntime(renderer, scene, () => state);
  try {
    scene.add(boundary);
    const owner = rendererOwner(worker, boundary);
    assert.equal(owner._bindPresentationMesh(packetOwned ? captured : entity, boundary), true);
    assert.equal(entity.presentationAdmission, PRESENTATION_ADMISSION.pending);
    await publishRefinery(boundary, captured);
    assert.equal(captured.presentationAdmission, PRESENTATION_ADMISSION.ready);
    assert.equal(boundary.userData.authoredAssetState, 'authored');
    return { entity, state, captured, boundary };
  } finally {
    unbindRuntime();
  }
}

test('cold station publication reaches its already bound live worker row', async () => {
  const { entity, state } = await publishCapturedRefinery();
  assert.equal(entity.presentationAdmission, PRESENTATION_ADMISSION.ready);
  assert.equal(presentationStatusWord(entity), null);
  assert.equal(presentationAllowsPlayerFacingAction(entity, state), true);
});

test('a stale or mismatched station publication leaves the bound owner pending', async () => {
  const blockedCases = [
    { capturedLife: 1 },
    { capturedStationId: 'station_helios' },
    { archetype: 'place_station_trade_hub' },
  ];
  for (const packetOwned of [false, true]) {
    for (const blocked of blockedCases) {
      const options = { ...blocked, packetOwned };
      const { entity, state } = await publishCapturedRefinery(options);
      assert.equal(entity.presentationAdmission, PRESENTATION_ADMISSION.pending, JSON.stringify(options));
      assert.equal(presentationStatusWord(entity), 'Appearance loading');
      assert.equal(presentationAllowsPlayerFacingAction(entity, state), false);
    }
  }
});

test('a packet-owned refinery publishes its appearance to the structural contact', async () => {
  const { entity, state, captured, boundary } = await publishCapturedRefinery({ packetOwned: true });
  assert.equal(captured.mesh, boundary);
  assert.equal(captured.occupantGeneration, entity.occupantGeneration);
  assert.equal(state.entities.get(entity.id), entity);
  assert.equal(presentationStatusWord(entity), null);
  assert.equal(presentationAllowsPlayerFacingAction(entity, state), true);
});
