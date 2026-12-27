import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { installVisualOverrides, lodStandInFor } from '../src/render/visualOverrides.js';

test('authored stand-in color prevents bright textured surfaces from becoming white while loading', () => {
  const material = new THREE.MeshStandardMaterial({ color: 0xffffff });
  material.userData.spacefaceStandInColor = [.096, .096, .0936];
  const record = { url: 'test/stand-in-color.glb', assetId: 'SF_TEST_COLOR',
    bounds: { min: [-1,-.5,-.5], max: [1,.5,.5], size: [2,1,1], center: [0,0,0] },
    residency: { state: 'resident' }, primitives: [{ key: 'a', name: 'LOD2_Hull',
      geometry: new THREE.BoxGeometry(2,1,1), material, matrix: new THREE.Matrix4(), tags: { lod: 'lod2' } }] };
  const factory = { build() { return new THREE.Group(); } };
  installVisualOverrides(factory, { releaseMode: true, directAuthoredMount: true, admissionStandInRecord: () => record });
  const boundary = factory.build({ id: 94021, type: 'ship', isPlayer: true, alive: true, radius: 10, data: { defId: 'ship_kestrel' } });
  const substrate = boundary.children.find(child => child.userData?.authoredAdmissionSubstrate);
  const meshes = []; substrate.userData.resolvingMarker.traverse(o => { if (o.isMesh) meshes.push(o); });
  assert.equal(meshes.length, 1);
  assert.ok(Math.abs(meshes[0].geometry.getAttribute('color').getX(0) - .096) < .002);
  assert.equal(meshes[0].material.map, null, 'stand-in keeps its warmed map-free shader');
});

test('mirrored ship stand-ins keep decoded package UVs on their original corners', () => {
  const material = new THREE.MeshStandardMaterial({ map: new THREE.Texture() });
  const matrix = new THREE.Matrix4().makeScale(-2, 3, .5);
  for (const indexed of [true, false]) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute([0,0,0, 1,0,1, 0,1,1], 3));
    if (indexed) {
      geometry.setIndex([0, 1, 2]);
      geometry.setAttribute('uv', new THREE.Uint16BufferAttribute([0,0, 65535,0, 0,65535], 2, true));
    } else {
      const data = new THREE.InterleavedBuffer(new Uint16Array([9,0,0, 8,65535,0, 7,0,65535]), 3);
      geometry.setAttribute('uv', new THREE.InterleavedBufferAttribute(data, 2, 1, true));
    }
    geometry.computeVertexNormals();
    const marker = lodStandInFor({ type: 'ship', radius: 1 }, {
      bounds: { size: [2, 3, .5] }, primitives: [{ geometry, matrix, material, name: 'Hull' }],
    });
    const [plate] = marker.userData.standInMergedGroup.children;
    assert.equal(plate.material.map, material.map);
    const { attributes: { position, normal, uv }, index } = plate.geometry;
    const points = [0, 1, 2].map(k => new THREE.Vector3().fromBufferAttribute(position, index ? index.getX(k) : k));
    const face = new THREE.Triangle(...points).getNormal(new THREE.Vector3());
    assert.ok(face.z > 0);
    for (let i = 0; i < position.count; i++) {
      assert.ok(face.dot(new THREE.Vector3().fromBufferAttribute(normal, i)) > .9999);
      assert.ok(uv.getX(i) === position.getX(i) / -2 && uv.getY(i) === position.getY(i) / 3);
    }
    assert.equal(geometry.attributes.uv.getX(1), 1, 'source buffers stay intact');
  }
});
