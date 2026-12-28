import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createCrowdDraw } from '../src/render/instanceLayer/bodyArchetypes.js';
import { createVisualFactory, invalidateVisualFactoryCaches } from '../src/render/visualFactory.js';

const context = {
  createImageData: (width, height) => ({ data: new Uint8ClampedArray(width * height * 4), width, height }),
  putImageData() {}, fillRect() {}, strokeRect() {}, clearRect() {}, drawImage() {},
  save() {}, restore() {}, translate() {}, rotate() {}, scale() {}, setTransform() {},
  beginPath() {}, closePath() {}, moveTo() {}, lineTo() {}, arc() {}, rect() {}, fill() {}, stroke() {},
  quadraticCurveTo() {}, bezierCurveTo() {}, arcTo() {}, ellipse() {}, fillText() {},
  measureText: () => ({ width: 0 }), createLinearGradient: () => ({ addColorStop() {} }),
  createRadialGradient: () => ({ addColorStop() {} }),
};
globalThis.document ||= { createElement: () => ({ width: 256, height: 256, getContext: () => context }) };

test('merged mine details retain geometry, culling, arming and shared ownership', () => {
  const entity = { id: 71, type: 'mine', radius: 6, data: { kind: 'mine', armed: true } };
  const factory = createVisualFactory(), root = factory.build(entity);
  const sibling = factory.build({ ...entity, id: 72 });
  root.userData.updateRuntimeState(entity, 1.1);
  root.updateMatrixWorld(true);
  assert.equal(root.children.filter((object) => object.isMesh).length, 12);
  const mesh = root.getObjectByName('MineAnchorSpike_1'), geometry = mesh.geometry;
  assert.ok(geometry.userData.parts.some(part => part.name === 'MineDataPanel'));
  assert.equal(geometry, sibling.getObjectByName(mesh.name).geometry);
  assert.equal(geometry.index.count / 3, 24 + 192 + 12 + 320 + 2 * (24 + 80) + 336);
  assert.equal(root.getObjectByName('MineArmorRing').geometry.index.count / 3, 384 + 64);
  const spike = new THREE.ConeGeometry(0.07, 0.20, 4).rotateX(Math.PI);
  const stud = new THREE.CylinderGeometry(0.026, 0.03, 0.075, 6).rotateZ(Math.PI / 2);
  const cases = [
    ['MineAnchorSpike_1', spike, 3, (i) => {
      const a = i * Math.PI * 2 / 3 + Math.PI / 6;
      return new THREE.Matrix4().makeTranslation(Math.cos(a) * 0.30, -0.30, Math.sin(a) * 0.30);
    }],
    ['MineRingStud_1', stud, 8, (i) => {
      const a = i * Math.PI / 4;
      return new THREE.Matrix4().makeTranslation(Math.cos(a) * 0.478, -0.02, Math.sin(a) * 0.478)
        .multiply(new THREE.Matrix4().makeRotationY(-a));
    }],
  ];
  for (const [name, source, count, transform] of cases) {
    const range = geometry.userData.parts.find(part => part.name === name);
    const positions = source.getAttribute('position'), normals = source.getAttribute('normal');
    assert.equal(range.count, source.index.count * count);
    geometry.computeBoundingSphere();
    for (let part = 0; part < count; part++) {
      const world = new THREE.Matrix4().multiplyMatrices(root.matrixWorld, transform(part));
      const n0 = new THREE.Matrix3().getNormalMatrix(world), n1 = new THREE.Matrix3().getNormalMatrix(mesh.matrixWorld);
      for (let i = 0; i < positions.count; i++) {
        const index = range.vertex + part * positions.count + i;
        const a = new THREE.Vector3().fromBufferAttribute(positions, i).applyMatrix4(world);
        const b = new THREE.Vector3().fromBufferAttribute(geometry.attributes.position, index).applyMatrix4(mesh.matrixWorld);
        assert.ok(a.distanceTo(b) < 1e-6);
        const an = new THREE.Vector3().fromBufferAttribute(normals, i).applyMatrix3(n0).normalize();
        const bn = new THREE.Vector3().fromBufferAttribute(geometry.attributes.normal, index).applyMatrix3(n1).normalize();
        assert.ok(an.distanceTo(bn) < 1e-6);
        const local = new THREE.Vector3().fromBufferAttribute(geometry.attributes.position, index);
        assert.ok(local.distanceTo(geometry.boundingSphere.center) <= geometry.boundingSphere.radius + 1e-6);
      }
      for (let i = 0; i < source.index.count; i++) {
        assert.equal(geometry.index.getX(range.start + part * source.index.count + i),
          range.vertex + source.index.getX(i) + part * positions.count);
      }
    }
    let disposed = false;
    geometry.addEventListener('dispose', () => { disposed = true; });
    geometry.dispose();
    assert.equal(disposed, false, 'one mine cannot dispose the shared geometry');
  }
  const camera = new THREE.OrthographicCamera(-20, 20, 20, -20, 0.1, 200);
  camera.position.set(0, 80, 0); camera.up.set(0, 0, -1); camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld(); camera.updateProjectionMatrix();
  const frustum = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
  const details = [mesh, root.getObjectByName('MineArmorRing')];
  root.position.x = 20.05; root.updateMatrixWorld(true);
  assert.ok(details.every((mesh) => frustum.intersectsObject(mesh)), 'edge details remain visible');
  root.position.x = 60; root.updateMatrixWorld(true);
  assert.ok(details.every((mesh) => !frustum.intersectsObject(mesh)));
  root.position.x = 0; root.updateMatrixWorld(true);
  assert.ok(details.every((mesh) => frustum.intersectsObject(mesh)), 'details re-enter');
  const vane = root.getObjectByName('MineSensorVane_1'), before = vane.position.clone();
  root.userData.updateRuntimeState(entity, 2);
  assert.ok(before.distanceTo(vane.position) > 0, 'sensor sweep still advances');
  for (let i = 0; i < 4; i++) {
    const paddle = root.getObjectByName('MineSensorVane_' + (i + 1));
    const horn = root.getObjectByName('MineProximityAntenna_' + (i + 1));
    assert.ok(Math.abs(paddle.position.length() - .67) < 1e-6);
    assert.ok(Math.abs(horn.position.length() - .96) < 1e-6);
    assert.ok(Math.abs(paddle.position.distanceTo(horn.position) - .29) < 1e-6);
    assert.equal(horn.rotation.y, paddle.rotation.y);
    assert.ok(Math.abs(paddle.rotation.y - vane.rotation.y + i * Math.PI / 2) < 1e-6);
  }
  root.userData.updateRuntimeState({ ...entity, data: { ...entity.data, armed: false } }, 3);
  assert.equal(root.userData.visualArmed, false);
  assert.equal(root.getObjectByName('MineArmingLens').material.name, 'MineWarningLensSafe');
  const prior = details[0].geometry;
  invalidateVisualFactoryCaches();
  assert.notEqual(factory.build(entity).getObjectByName('MineAnchorSpike_1').geometry, prior);
  spike.dispose(); stud.dispose();
});

test('shared hardware keeps per-body spin, arming groups, blink owners and direct fallback', () => {
  const factory = createVisualFactory(), scene = new THREE.Scene(), draws = [];
  const pool = createCrowdDraw(scene, { onMeshCreated: m => draws.push(m) });
  const roots = [];
  for (const type of ['mine', 'vectormine', 'beacon']) {
    for (let i = 0; i < 3; i++) {
      const e = { type, id: roots.length + 1, radius: 4, data: { armed: i > 0 } };
      const root = factory.build(e);
      root.position.x = 10 * e.id;
      root.userData.updateRuntimeState?.(e, 3);
      scene.add(root);
      roots.push(root);
    }
  }
  const vane = roots[1].getObjectByName('MineSensorVane_1');
  const fin = roots[4].getObjectByName('VectorMineEmitter_1');
  const keel = roots[4].getObjectByName('VectorMineKeel');
  const groups = fin.geometry.groups;
  assert.equal(groups.length, 2, 'blade and boss share one shell draw');
  assert.equal(groups[0].materialIndex, 0);
  assert.equal(groups[1].materialIndex, 2, 'nozzle still owns the arming material');
  assert.equal(groups[0].start, 0);
  assert.equal(groups[0].count, groups[1].start);
  assert.equal(groups[1].start + groups[1].count, fin.geometry.index.count);
  assert.equal(keel.matrixAutoUpdate, false);
  assert.equal(fin.matrixAutoUpdate, true);
  const blink = roots[6].children.find(m => m.userData.blink);
  const stats = pool.sync(roots);
  assert.ok(stats.instances > 60 && stats.drawCalls < 32);
  assert.ok(blink.visible && !fin.visible && !vane.visible);
  const tips = draws.filter(m => m.geometry === fin.geometry);
  assert.ok(tips.every(mesh => mesh.geometry.groups.length === 2));
  assert.equal(tips.find(m => m.material[2].name === 'VectorMineEmitterSafe').count, 4);
  assert.equal(tips.find(m => m.material[2].name === 'VectorMineEmitterArmed').count, 8);
  const vanes = draws.find(m => m.geometry === vane.geometry);
  const matrix = new THREE.Matrix4();
  vanes.getMatrixAt(4, matrix);
  assert.ok(matrix.elements.every((v, i) => Math.abs(v - vane.matrixWorld.elements[i]) < 1e-5));
  roots[4].position.z += 7;
  roots[4].userData.updateRuntimeState({ data: { armed: true } }, 5);
  const previousFin = fin.position.clone();
  roots[4].userData.updateRuntimeState({ data: { armed: true } }, 6);
  assert.ok(previousFin.distanceTo(fin.position) > 0, 'the live emitter keeps turning');
  vanes.userData.pipelinesPending = true;
  roots[3].userData.updateRuntimeState({ data: { armed: true } }, 5);
  pool.sync(roots);
  assert.ok(vane.visible && vanes.count === 0);
  assert.equal(keel.matrixWorld.elements[14], 7, 'the fixed mount follows the moving body');
  assert.equal(draws.find(m => m.geometry === fin.geometry && m.material[2].name === 'VectorMineEmitterArmed').count, 12);
  pool.sync([]);
  assert.ok(fin.visible && draws.every(m => m.count === 0));
  pool.dispose();
  invalidateVisualFactoryCaches();
});
