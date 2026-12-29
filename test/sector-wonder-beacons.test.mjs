import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import * as THREE from 'three';
import { SECTOR_WONDER_MANIFESTS } from '../src/data/sectorWonders.js';

// Aim through the centre of a fresh amber lamp, before any part of
// its progress collar has been earned. Check the released opaque hull
// at both a steep angle and a low sightline from the charted approach.
test('the six lamps sit clear of the actual LOD0 superstructures', async t => {
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
  await MeshoptDecoder.ready;
  const material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  t.after(() => material.dispose());
  const blocked = [];
  for (const site of SECTOR_WONDER_MANIFESTS) {
    const model = site.visualRoot.placeId;
    const glb = readFileSync(new URL('../assets/ships/release/parts/places/' + model + '.glb', import.meta.url));
    const root = (await io.readBinary(glb)).getRoot();
    const lamp = site.stages[0].presentation.fixtures[0];
    const socket = root.listNodes().find(node => node.getName() === lamp.socketId);
    const center = new THREE.Vector3().fromArray(socket.getWorldTranslation());
    const hull = [];
    for (const node of root.listNodes()) {
      if (!node.getName().startsWith('LOD0_')) continue;
      for (const primitive of node.getMesh()?.listPrimitives() || []) {
        const points = primitive.getAttribute('POSITION');
        const coords = new Float32Array(points.getCount() * 3);
        const v = [];
        for (let i = 0; i < points.getCount(); i++) coords.set(points.getElement(i, v), i * 3);
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(coords, 3));
        const index = primitive.getIndices();
        if (index) geo.setIndex(new THREE.BufferAttribute(index.getArray(), 1));
        geo.applyMatrix4(new THREE.Matrix4().fromArray(node.getWorldMatrix()));
        hull.push(new THREE.Mesh(geo, material));
      }
    }
    assert.ok(hull.length > 0);
    const a = site.mapAnnotation.coursePos, b = site.placement.pos;
    const low = new THREE.Vector3(a.x - b.x, 0, a.z - b.z).normalize();
    low.applyAxisAngle(new THREE.Vector3(0, 1, 0), site.placement.rot);
    low.y = 0.32;
    const ray = new THREE.Raycaster();
    for (const dir of [new THREE.Vector3(0, 1, 0), low.normalize()]) {
      const eye = center.clone().addScaledVector(dir, 200);
      const clear = height => {
        ray.set(eye.clone().add(new THREE.Vector3(0, height, 0)), dir.clone().negate());
        ray.far = 200 - lamp.radius * 0.5;
        return ray.intersectObjects(hull, false).length === 0;
      };
      if (!clear(lamp.height || 0)) blocked.push([site.name, dir.y === 1 ? 'overhead' : 'approach']);
    }
    for (const mesh of hull) mesh.geometry.dispose();
  }
  assert.deepEqual(blocked, []);
});
