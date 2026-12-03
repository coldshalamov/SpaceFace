import assert from 'node:assert/strict';
import test from 'node:test';
import { BoxGeometry, Mesh, Scene } from 'three';

import { render, shouldRetainVisibleEntityMesh } from '../src/render/renderer.js';

const scene = {};

function mesh(overrides = {}) {
  return { visible: true, parent: scene, ...overrides };
}

test('residency keeps a mounted visible ship boundary through a transient poll miss', () => {
  const entity = { id: 471, type: 'ship', alive: true };
  assert.equal(shouldRetainVisibleEntityMesh(entity, mesh(), scene), true);
});

test('visible-boundary retention does not pin hidden or detached content', () => {
  const ship = { id: 471, type: 'ship', alive: true };
  assert.equal(shouldRetainVisibleEntityMesh(ship, mesh({ visible: false }), scene), false);
  assert.equal(shouldRetainVisibleEntityMesh(ship, mesh({ parent: {} }), scene), false);
  assert.equal(shouldRetainVisibleEntityMesh({ ...ship, alive: false }, mesh(), scene), false);
});

test('residency retention stays limited to mobile hull classes', () => {
  assert.equal(shouldRetainVisibleEntityMesh({ id: 4, type: 'wreck', alive: true }, mesh(), scene), true);
  assert.equal(shouldRetainVisibleEntityMesh({ id: 5, type: 'asteroid', alive: true }, mesh(), scene), false);
  assert.equal(shouldRetainVisibleEntityMesh({ id: 6, type: 'station', alive: true }, mesh(), scene), false);
});

test('a second cold remount keeps the last visible body until a replacement can draw', () => {
  const scene = new Scene();
  const entity = { id: 471, type: 'ship', alive: true, occupantGeneration: 4, data: {} };
  const shown = new Mesh(new BoxGeometry());
  const cold = () => {
    const root = new Mesh(new BoxGeometry());
    root.visible = false;
    root.userData.geometryPending = true;
    return root;
  };
  const middle = cold();
  const newest = cold();
  const owner = Object.assign(Object.create(render), {
    state: { world: { enterSerial: 8 }, entities: new Map([[entity.id, entity]]) },
    scene, _meshes: new Map([[entity.id, shown]]), _meshesVersion: 0,
    _despawnDisposeQueue: [], _unbindPresentationMesh() {}, _queueAssetResidencyDiagnosticsPublish() {},
  });
  scene.add(shown);
  owner._retireAppearanceMesh(entity, shown, middle);
  const bridge = owner._rebuildBridges.get(entity.id);
  bridge.frames = 6;
  scene.add(middle);
  owner._meshes.set(entity.id, middle);

  owner._retireAppearanceMesh(entity, middle, newest);
  assert.ok(shown.parent === scene && shown.visible, 'the outgoing hull still owns the picture');
  assert.equal(owner._rebuildBridges.get(entity.id), bridge);
  assert.equal(bridge.replacement, newest);
  assert.equal(bridge.frames, 6, 'a new revision cannot extend the old hull lifetime');
  assert.deepEqual(owner._despawnDisposeQueue, [middle]);

  scene.add(newest);
  owner._meshes.set(entity.id, newest);
  const nextLife = { ...entity, occupantGeneration: 5 };
  owner.state.entities.set(entity.id, nextLife);
  owner._retireAppearanceMesh(nextLife, newest, cold());
  assert.equal(shown.parent, null, 'reused entity IDs cannot inherit the previous life');
  assert.equal(owner._rebuildBridges.has(entity.id), false);
});
