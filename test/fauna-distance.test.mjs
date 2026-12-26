import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { createVisualFactory } from '../src/render/visualFactory.js';
import { releaseOwnedSurface } from '../src/render/disposeSubtree.js';

const factory = createVisualFactory();
function animal(name) {
  const kelpRoot = name === 'kelp_root';
  return { type: 'fauna', id: 14, alive: true, pos: { x: 8, z: 0 }, rot: 0,
    data: { ecology: { speciesId: kelpRoot ? 'drift_kelp' : name, kelpRoot, driveState: 'drift' } } };
}

const camera = new THREE.PerspectiveCamera(50, 16 / 9, 1, 14000);
function present(root, depth) {
  root.position.z = -depth;
  root.updateMatrixWorld(true);
  root.update(camera);
  assert.equal(root.children.filter(child => child.visible).length, 1);
  const shown = root.levels[root.getCurrentLevel()].object;
  assert.equal(shown.visible, true);
  return shown;
}

function surface(root) {
  let calls = 0, triangles = 0;
  const materials = new Set();
  root.traverseVisible(node => {
    if (!node.isMesh) return;
    calls++;
    triangles += node.geometry.index.count / 3;
    materials.add(node.material);
  });
  return { calls, triangles, materials };
}

test('the Ceres colony remains three-dimensional at a distance with fewer submissions and the same owned finishes', () => {
  let calls = 0, triangles = 0;
  for (const [name, count] of Object.entries({
    suture_mite: 6, archive_crab: 2, casket_worm: 3, stone_lung: 1, kelp_root: 2, drift_kelp: 12,
  })) {
    const e = animal(name);
    const root = factory.build(e);
    assert.equal(root.userData.speciesId, e.data.ecology.speciesId);
    assert.equal(root.userData.kind, 'fauna');
    const detail = present(root, 90);
    const full = surface(detail);
    const small = present(root, 1600);
    const reduced = surface(small);
    assert.notEqual(detail, small, name);
    assert.ok(reduced.calls >= 1 && reduced.calls < full.calls, name);
    assert.ok(reduced.triangles < full.triangles * .3, name);
    for (const material of reduced.materials) assert.ok(full.materials.has(material), name);
    const extent = part => new THREE.Box3().setFromObject(part, true).getSize(new THREE.Vector3());
    const ratio = extent(small).divide(extent(detail));
    for (const component of ratio) assert.ok(component > .79 && component < 1.21, name);
    small.traverse(node => {
      if (!node.isMesh) return;
      const g = node.geometry, p = g.attributes.position;
      assert.equal(g.userData.spacefaceSharedAsset, true);
      assert.equal(g.attributes.uv.count, p.count);
      let volume = 0;
      const a = new THREE.Vector3(), b = a.clone(), c = a.clone();
      for (let i = 0; i < g.index.count; i += 3) {
        a.fromBufferAttribute(p, g.index.getX(i));
        b.fromBufferAttribute(p, g.index.getX(i + 1));
        c.fromBufferAttribute(p, g.index.getX(i + 2));
        volume += a.dot(b.cross(c)) / 6;
      }
      assert.ok(volume > 0, node.name);
    });
    calls += reduced.calls * count;
    triangles += reduced.triangles * count;
    assert.equal(present(root, 90), detail, 'an immediate cut brings back the original animal');
    const releases = [];
    root.traverse(node => releaseOwnedSurface(node, resource => releases.push(resource)));
    for (const m of full.materials) assert.equal(releases.filter(v => v === m).length, 1);
  }
  assert.ok(calls <= 64 && triangles < 8200, JSON.stringify({ calls, triangles }));
  assert.equal(factory.build(animal('blind_shepherd')).isLOD, undefined);
});

test('the two projected size thresholds hold through zoom jitter and restore focused animals', () => {
  const e = animal('suture_mite'), root = factory.build(e);
  const show = width => present(root, 6.4 * (1 + 720 * camera.projectionMatrix.elements[5] / width));
  const detail = show(52);
  assert.equal(show(38), detail);
  const small = show(30);
  assert.notEqual(small, detail);
  assert.equal(show(38), small);
  assert.equal(show(48), detail);
  e.data.ecology.driveState = 'charge';
  root.userData.updateAuthoredMotion(e, 2, {}, { player: { targetId: e.id } });
  assert.equal(show(9), detail);
  assert.equal(root.userData.faunaDriveState, 'charge');
  assert.equal(root.userData.faunaMotionRead, 'defense');
  assert.ok(detail.rotation.x < 0);
  root.userData.updateAuthoredMotion(e, 3, {}, { player: {} });
  assert.equal(show(9), small);
  assert.deepEqual(small.scale.toArray(), detail.scale.toArray());
  assert.deepEqual(small.quaternion.toArray(), detail.quaternion.toArray());
  assert.equal(small.getObjectByName('sm_eye_distant').material, detail.getObjectByName('sm_eye').material);
});

test('both kelp levels follow the live stem, including a broken connection', () => {
  const e = animal('drift_kelp');
  const parent = { id: 5, alive: true, pos: { x: -13, z: 17 }, data: { ecology: { kelpLinks: [e.id] } } };
  Object.assign(e.data.ecology, { kelpRootId: parent.id, kelpIndex: 0 });
  const state = { entities: new Map([[parent.id, parent]]) };
  const root = factory.build(e);
  root.userData.updateAuthoredMotion(e, 1.6, {}, state);
  const stem = present(root, 1600).getObjectByName('dk_cord_distant');
  const original = root.userData.kelpLink.cord;
  assert.equal(stem.visible, true);
  assert.deepEqual(stem.matrixWorld.toArray(), original.matrixWorld.toArray());
  assert.ok(stem.scale.y > 20);
  parent.alive = false;
  root.userData.updateAuthoredMotion(e, 2, {}, state);
  assert.equal(original.scale.y, 0);
  assert.equal(stem.visible, false);
});
