import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import { worldSiteManifestById } from '../src/data/worldSiteManifests.js';
import { SECTOR_WONDER_MANIFESTS } from '../src/data/sectorWonders.js';
import { createWorldSiteRecord, planWorldSiteMaterialization } from '../src/systems/worldSiteKernel.js';
import { installWorldSitePresentation } from '../src/render/worldSitePresentation.js';

const SITE_ID = 'world_site_helios_relay';

function socketRoot(names) {
  const root = new THREE.Group();
  for (const name of names) {
    const socket = new THREE.Object3D();
    socket.name = name;
    socket.userData.spacefaceSocket = true;
    root.add(socket);
  }
  return root;
}

test('each wonder closes a single beacon collar as work lands, including a steady secured pose and rollback', () => {
  for (const manifest of SECTOR_WONDER_MANIFESTS) {
    const projection = planWorldSiteMaterialization(manifest, createWorldSiteRecord(manifest, { tick: 0 })).root.presentation;
    const entity = { data: { role: 'world_site_root', worldSiteId: manifest.id, worldSitePresentation: projection } };
    const root = socketRoot(['SOCKET_Emissive']);
    const controller = installWorldSitePresentation(root, entity);
    const mesh = root.getObjectByName('WorldSiteFixture_wonder_status');
    const geometry = mesh.geometry;
    const binding = mesh.userData.worldSiteFixtureTarget;
    const { radius, height = 0 } = projection.fixtures[0];
    const collar = radius * 0.85;
    const lens = geometry.drawRange.count;
    const quiet = { reducedMotion: true, reducedFlash: true };
    assert.equal(controller.diagnostics().installed, 1);
    assert.ok(geometry.index.count <= 168 * 3, 'within the previous sphere budget');
    const ray = new THREE.Raycaster();
    const hits = () => {
      root.updateMatrixWorld(true);
      return ray.intersectObject(mesh).length > 0;
    };
    for (const [i, op] of manifest.operations.entries()) {
      // Sample the face just off the shared edge at exactly half pitch.
      const theta = (i + .45) * Math.PI * 2 / manifest.operations.length;
      ray.set(new THREE.Vector3(collar * Math.sin(theta), height + 8, collar * Math.cos(theta)), new THREE.Vector3(0, -1, 0));
      assert.equal(binding.componentId, op.componentId);
      assert.equal(hits(), false, op.id);
      projection.componentStatuses[op.componentId] = op.to;
      controller.update(entity, 10 + i, quiet);
      assert.ok(hits(), op.id);
    }
    assert.equal(geometry.drawRange.count, geometry.index.count);
    assert.equal(binding.componentId, null);
    projection.stageId = 'secured';
    projection.fixtures = manifest.stages[1].presentation.fixtures;
    controller.update(entity, 4);
    assert.equal(mesh.material.color.getHex(), projection.fixtures[0].color);
    assert.equal(mesh.parent.scale.x, 1);
    projection.stageId = 'working';
    projection.fixtures = manifest.stages[0].presentation.fixtures;
    projection.componentStatuses[manifest.operations[0].componentId] = 'failed';
    controller.update(entity, 6);
    assert.equal(mesh.geometry.drawRange.count, lens);
    assert.equal(binding.componentId, manifest.operations[0].componentId);
    assert.equal(mesh.material.color.getHex(), projection.fixtures[0].color);
    controller.dispose();
  }
});

test('every authored stage projects bounded visible fixtures and animation bindings', () => {
  const manifest = worldSiteManifestById(SITE_ID);
  for (const stage of manifest.stages) {
    assert.ok(stage.presentation);
    assert.ok(stage.presentation.fixtures.some((entry) => entry.kind === 'status-light'));
    assert.ok(stage.presentation.fixtures.some((entry) => entry.kind === 'ring' || entry.kind === 'bar'));
    assert.ok(stage.presentation.animations.length > 0);
    assert.ok(stage.presentation.fixtures.length <= 12);
    assert.ok(stage.presentation.animations.length <= 12);
  }
  const plan = planWorldSiteMaterialization(manifest, createWorldSiteRecord(manifest, { tick: 0 }));
  assert.equal(plan.root.presentation.stageId, 'damaged');
  assert.equal(plan.root.presentation.fixtures, manifest.stages[0].presentation.fixtures);
  assert.equal(plan.root.presentation.componentStatuses.relay_core, 'damaged');
});

test('render controller attaches to verified sockets, animates render-only, honors a11y, and disposes once', () => {
  const manifest = worldSiteManifestById(SITE_ID);
  const presentation = planWorldSiteMaterialization(
    manifest, createWorldSiteRecord(manifest, { tick: 0 }),
  ).root.presentation;
  const socketNames = [...new Set(presentation.fixtures.map((entry) => entry.socketId))];
  const root = socketRoot(socketNames);
  const entity = { data: { worldSitePresentation: presentation } };
  const before = structuredClone(entity.data.worldSitePresentation);
  const controller = installWorldSitePresentation(root, entity);
  assert.ok(controller);
  assert.equal(controller.diagnostics().missingSockets.length, 0);

  const meshes = [];
  root.traverse((object) => { if (object.userData.worldSitePresentationFixtureId) meshes.push(object); });
  assert.equal(meshes.length, presentation.fixtures.length);
  for (const mesh of meshes) assert.equal(mesh.parent.parent.name, presentation.fixtures.find(
    (entry) => entry.id === mesh.userData.worldSitePresentationFixtureId,
  ).socketId);

  const animated = meshes.find((mesh) => mesh.userData.worldSitePresentationFixtureId === 'relay_status');
  controller.update(entity, 0.0, { reducedMotion: false, reducedFlash: false });
  const fullA = animated.material.opacity;
  controller.update(entity, 0.25, { reducedMotion: false, reducedFlash: false });
  const fullB = animated.material.opacity;
  assert.notEqual(fullA, fullB, 'damaged fixture stutters on opacity from simulation time');

  // A damaged fixture suppresses the healthy scale pulse (the opacity stutter carries the
  // failure signal); once its component is repaired the authored pulse channel returns.
  entity.data.worldSitePresentation = {
    ...entity.data.worldSitePresentation,
    componentStatuses: {
      ...entity.data.worldSitePresentation.componentStatuses,
      relay_core: 'operational',
    },
  };
  controller.update(entity, 0.0, { reducedMotion: false, reducedFlash: false });
  const healedA = animated.parent.scale.x;
  controller.update(entity, 0.25, { reducedMotion: false, reducedFlash: false });
  assert.notEqual(animated.parent.scale.x, healedA, 'restored fixture pulses on scale from simulation time');
  entity.data.worldSitePresentation = before;

  controller.update(entity, 0.0, { reducedMotion: true, reducedFlash: true });
  const reducedA = { scale: animated.parent.scale.x, opacity: animated.material.opacity };
  controller.update(entity, 12.0, { reducedMotion: true, reducedFlash: true });
  assert.deepEqual({ scale: animated.parent.scale.x, opacity: animated.material.opacity }, reducedA,
    'reduced motion/flash uses a stable readable canonical pose');

  const objectCount = meshes.length;
  for (let i = 0; i < 1000; i += 1) controller.update(entity, i / 60, {
    reducedMotion: false, reducedFlash: false,
  });
  const afterMeshes = [];
  root.traverse((object) => { if (object.userData.worldSitePresentationFixtureId) afterMeshes.push(object); });
  assert.equal(afterMeshes.length, objectCount, 'steady-state update allocates no scene objects');
  assert.deepEqual(entity.data.worldSitePresentation, before, 'renderer never mutates simulation projection');

  let geometryDisposals = 0;
  let materialDisposals = 0;
  for (const mesh of meshes) {
    const disposeGeometry = mesh.geometry.dispose.bind(mesh.geometry);
    const disposeMaterial = mesh.material.dispose.bind(mesh.material);
    mesh.geometry.dispose = () => { geometryDisposals += 1; disposeGeometry(); };
    mesh.material.dispose = () => { materialDisposals += 1; disposeMaterial(); };
  }
  controller.dispose();
  controller.dispose();
  assert.equal(geometryDisposals, meshes.length);
  assert.equal(materialDisposals, meshes.length);
  assert.equal(root.children.some((object) => object.userData.worldSitePresentationOwned), false);
});

test('missing authored sockets fail closed with bounded diagnostics', () => {
  const manifest = worldSiteManifestById(SITE_ID);
  const presentation = planWorldSiteMaterialization(
    manifest, createWorldSiteRecord(manifest, { tick: 0 }),
  ).root.presentation;
  const controller = installWorldSitePresentation(new THREE.Group(), {
    data: { worldSitePresentation: presentation },
  });
  assert.ok(controller);
  assert.equal(controller.diagnostics().installed, 0);
  assert.ok(controller.diagnostics().missingSockets.length > 0);
  controller.dispose();
});
