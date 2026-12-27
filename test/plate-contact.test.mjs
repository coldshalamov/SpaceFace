import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { closestPlateHit, plateBlocks } from '../src/render/weapons/plateContact.js';
import { WeaponVfxPresenter } from '../src/render/weapons/presenter.js';

function agree(mesh, ray) {
  const expected = [], actual = [];
  mesh.raycast(ray, expected);
  expected.sort((a, b) => a.distance - b.distance);
  assert.ok(closestPlateHit(mesh, ray, actual));
  assert.equal(actual.length, expected.length ? 1 : 0);
  if (actual.length) {
    assert.ok(actual[0].object === mesh);
    assert.equal(actual[0].distance, expected[0].distance);
    assert.ok(actual[0].point.equals(expected[0].point));
  }
  return actual.length;
}

test('a rotating, scaled hull gives the same first plate from either side, across cutouts and range limits', t => {
  const geo = new THREE.TorusGeometry(2, .6, 16, 32);
  const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial());
  t.after(() => { geo.dispose(); mesh.material.dispose(); });
  mesh.scale.set(.72, 1.7, 1.01);
  mesh.position.set(4, -.4, 21);
  let hits = 0;
  for (const side of [THREE.FrontSide, THREE.BackSide, THREE.DoubleSide]) {
    mesh.material.side = side;
    for (let i = 0; i < 16; i++) {
      mesh.rotation.set(.12 * i, .3, -.13 * i);
      mesh.updateMatrixWorld(true);
      const start = new THREE.Vector3(i % 4 === 0 ? 0 : 2.015, .023, 4).applyMatrix4(mesh.matrixWorld);
      const toward = new THREE.Vector3(0, 0, -1).transformDirection(mesh.matrixWorld);
      const ray = new THREE.Raycaster(start, toward, i % 5 === 0 ? 4 : 0, i % 6 === 0 ? 1 : 12);
      geo.setDrawRange(i % 2 ? 141 : 0, i % 3 ? Infinity : 1233);
      hits += agree(mesh, ray);
    }
  }
  assert.ok(hits > 0 && hits < 48);
});

test('signed, interleaved hull positions keep exact face edges and invalidate blocks when a panel changes', t => {
  const geo = new THREE.PlaneGeometry(2, 2, 28, 16);
  const from = geo.attributes.position;
  const packed = new Int16Array(4 * from.count);
  for (let i = 0; i < from.count; ++i) {
    packed[4 * i + 1] = Math.round(from.getX(i) * 32767);
    packed[4 * i + 2] = Math.round(from.getY(i) * 32767);
  }
  const attr = new THREE.InterleavedBufferAttribute(new THREE.InterleavedBuffer(packed, 4), 3, 1, true);
  geo.setAttribute('position', attr);
  const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial());
  t.after(() => { geo.dispose(); mesh.material.dispose(); });
  const ray = new THREE.Raycaster(new THREE.Vector3(0, .5, 3), new THREE.Vector3(0, 0, -1));
  assert.equal(agree(mesh, ray), 1);
  const old = plateBlocks(geo);
  assert.ok(old === plateBlocks(geo));
  for (let i = 0; i < attr.count; ++i) attr.setY(i, attr.getY(i) * .25);
  attr.needsUpdate = true;
  assert.ok(plateBlocks(geo) !== old);
  assert.equal(agree(mesh, ray), 0);
  const shifted = plateBlocks(geo);
  geo.index.needsUpdate = true;
  assert.ok(plateBlocks(geo) !== shifted);
  mesh.raycast = () => {};
  assert.equal(closestPlateHit(mesh, ray, []), false);
});

test('the scorch on a dense, range-limited plate uses the same clipped triangles as direct projection', t => {
  function shot(dynamic) {
    const geometry = new THREE.PlaneGeometry(8, 8, 48, 42);
    geometry.rotateY(-Math.PI / 2);
    geometry.translate(-2, 0, 0);
    if (dynamic) geometry.index.setUsage(THREE.DynamicDrawUsage);
    geometry.setDrawRange(69, 7800);
    const plate = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial());
    const scene = new THREE.Scene();
    scene.add(plate);
    const state = { entities: new Map([[7, { id: 7, type: 'ship', alive: true, radius: 4 }]]),
      render: { meshes: new Map([[7, plate]]), scene }, settings: {}, simTime: 0 };
    const presenter = new WeaponVfxPresenter({ state, scene });
    t.after(() => { presenter.dispose(); geometry.dispose(); plate.material.dispose(); });
    presenter.handleHit({ targetId: 7, weaponId: 'wpn_autocannon_s', pos: { x: -4, z: .1 },
      normal: { x: -1, z: 0 }, approach: { x: 1, z: 0 } }, false);
    const pool = presenter.scorches;
    assert.equal(pool.update(.1, presenter._scorchPoseCallback), 1);
    const image = pool.material.uniforms.receiverFaces.value.image;
    const start = pool.surface.getX(0) * image.width * 4;
    assert.ok(pool.surface.getY(0) >= 6);
    return image.data.slice(start, start + 4 * pool.surface.getY(0));
  }
  assert.deepEqual(shot(false), shot(true));
});
