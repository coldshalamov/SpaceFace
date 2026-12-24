import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { installVisualOverrides } from '../src/render/visualOverrides.js';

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
