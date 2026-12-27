import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import {
  nacelleShellGeometry, nacelleHardwareGeometry, nacelleGlowGeometry, nacelleFanGeometry,
} from '../src/render/engineNacelle.js';

function parts(t) {
  const material = new THREE.MeshBasicMaterial({ side: THREE.FrontSide });
  const meshes = [nacelleShellGeometry, nacelleHardwareGeometry, nacelleGlowGeometry, nacelleFanGeometry]
    .map(build => new THREE.Mesh(build(), material));
  t.after(() => {
    for (const mesh of meshes) mesh.geometry.dispose();
    material.dispose();
  });
  return meshes;
}

test('the four native nacelle parts retain the mount envelope, indexed winding and panel UVs', t => {
  let triangles = 0, min = Infinity, max = -Infinity, radius = 0;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3();
  for (const mesh of parts(t)) {
    const { index, attributes } = mesh.geometry;
    const { position, normal, uv } = attributes;
    assert.ok(index && index.count % 3 === 0);
    assert.equal(position.count, normal.count);
    assert.equal(position.count, uv.count);
    triangles += index.count / 3;
    for (let i = 0; i < position.count; i++) {
      a.fromBufferAttribute(position, i);
      min = Math.min(min, a.x); max = Math.max(max, a.x);
      radius = Math.max(radius, Math.hypot(a.y, a.z));
      assert.ok(Math.abs(n.fromBufferAttribute(normal, i).length() - 1) < 1e-5);
    }
    for (let i = 0; i < index.count; i += 3) {
      const j = index.getX(i), k = index.getX(i + 1), l = index.getX(i + 2);
      a.fromBufferAttribute(position, j);
      b.fromBufferAttribute(position, k);
      c.fromBufferAttribute(position, l);
      const face = b.sub(a).cross(c.sub(a)).normalize();
      for (const slot of [j, k, l]) assert.ok(face.dot(n.fromBufferAttribute(normal, slot)) > 0.8);
      const u = uv.getX(j), v = uv.getY(j);
      const area = (uv.getX(k) - u) * (uv.getY(l) - v) - (uv.getX(l) - u) * (uv.getY(k) - v);
      assert.ok(Math.abs(area) > 1e-6, 'each face has usable texture coordinates');
    }
  }
  assert.ok(triangles <= 495);
  assert.ok(Math.abs(min + 0.694) < 1e-5 && Math.abs(max - 0.4) < 1e-5 && Math.abs(radius - 0.35) < 1e-5);
});

test('the backlit rotor turns inside the bore and fixed clamps interrupt the side vent', t => {
  const meshes = parts(t), [shell, hardware, glow, fan] = meshes;
  const ray = new THREE.Raycaster();
  function rear(radius, angle, list = meshes) {
    ray.ray.origin.set(-1, radius * Math.cos(angle), radius * Math.sin(angle));
    ray.ray.direction.set(1, 0, 0);
    return ray.intersectObjects(list, false)[0]?.object;
  }
  function rotor(angle) {
    fan.rotation.x = angle;
    fan.updateMatrixWorld(true);
    let silhouette = '';
    for (let j = 0; j < 72; j++) {
      const first = rear(0.15, j * Math.PI / 36);
      assert.ok(first === fan || first === glow, 'no closed jacket face occludes the turbine');
      silhouette += first === fan ? 'X' : '.';
    }
    const dark = silhouette.split('X').length - 1;
    assert.ok(dark > 14 && dark < 48, 'both the swept vanes and incandescent throat show');
    return silhouette;
  }
  assert.notEqual(rotor(0), rotor(0.4));
  assert.equal(rear(0.025, 0.04), fan);
  assert.equal(rear(0.268, 0.04), glow);
  assert.equal(rear(0.268, 0.04, [shell, hardware, fan]), hardware, 'unpowered seat is solid');
  for (const [angle, expected] of [[Math.PI / 12, hardware], [Math.PI / 4, glow]]) {
    const y = Math.cos(angle), z = Math.sin(angle);
    ray.ray.origin.set(-0.44, y, z);
    ray.ray.direction.set(0, -y, -z);
    assert.equal(ray.intersectObjects(meshes, false)[0]?.object, expected);
  }
  ray.ray.origin.set(1, 0.06, 0);
  ray.ray.direction.set(-1, 0, 0);
  assert.equal(ray.intersectObjects(meshes, false)[0]?.object, hardware, 'forward intake is closed at the back');
});
