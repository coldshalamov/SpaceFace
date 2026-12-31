// The press marks, door lamps and wall tag are each one mesh for the whole hall. A mesh may only be left out of a
// picture when nothing it draws could have been in it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createFoundrySet } from '../src/render/arenaSets/foundrySet.js';

const NAMES = ['press jaws', 'press racks', 'press lamps', 'press tell bars', 'blast door lamps', 'wall tag'];

test('a mark is left out only while none of it is on the glass, in play, near the floor and in the chase', async t => {
  const set = createFoundrySet(new THREE.Scene());
  t.after(() => set.dispose());
  await set.ready;
  set.anchorHall({ x: 0, z: 0 });
  const marks = NAMES.map(name => set.root.getObjectByName('Foundry ' + name));
  assert.ok(marks.every(Boolean));
  set.applyStaticSectorVisibility(null);
  assert.ok(marks.every(mark => mark.layers.mask === 1), 'behind the veil everything is taken once');

  const eye = new THREE.PerspectiveCamera(50, 16 / 9, 1, 4000), pilot = new THREE.Vector3(0, 10, 0);
  const frustum = new THREE.Frustum(), clip = new THREE.Matrix4(), at = new THREE.Matrix4(), box = new THREE.Box3();
  const seen = new Map(NAMES.map(name => [name, [0, 0]]));
  let simTime = 0;
  for (const [height, back] of [[160, 60], [420, 180], [40, 220]]) {
    for (let x = -1600; x <= 1600; x += 160) for (let z = -900; z <= 900; z += 180) {
      simTime += 1 / 3;
      set.frame(1 / 3, null, { simTime, camera: eye });
      pilot.set(x, 10, z);
      eye.position.set(x, height, z + back);
      eye.lookAt(pilot);
      eye.updateMatrixWorld(true);
      set.root.updateMatrixWorld(true);
      set.applyStaticSectorVisibility(eye, pilot, new Map(), {});
      frustum.setFromProjectionMatrix(clip.multiplyMatrices(eye.projectionMatrix, eye.matrixWorldInverse));
      marks.forEach((mark, k) => {
        seen.get(NAMES[k])[mark.layers.mask]++;
        if (mark.layers.mask || !mark.visible) return;
        mark.geometry.computeBoundingBox();
        for (let i = 0; i < (mark.isInstancedMesh ? mark.count : 1); i++) {
          if (mark.isInstancedMesh) mark.getMatrixAt(i, at); else at.identity();
          if (Math.abs(at.elements[0]) + Math.abs(at.elements[2]) < 0.001) continue; // put away by its own code
          // The racks' unseated quads wait far under the hall, so their one box is taken quad by quad.
          const quads = mark.isInstancedMesh ? 1 : mark.geometry.attributes.position.count / 4;
          for (let q = 0; q < quads; q++) {
            if (mark.isInstancedMesh) box.copy(mark.geometry.boundingBox);
            else {
              box.makeEmpty();
              for (let v = 0; v < 4; v++) box.expandByPoint(pilot.fromBufferAttribute(mark.geometry.attributes.position, q * 4 + v));
            }
            box.applyMatrix4(at);
            assert.ok(!frustum.intersectsBox(box), `${NAMES[k]} ${i}/${q} should be on the glass from ${x}, ${height}, ${z}`);
          }
        }
      });
    }
  }
  for (const name of ['press jaws', 'press lamps', 'wall tag']) {
    assert.ok(seen.get(name)[0] && seen.get(name)[1], `${name} is left out in some places and drawn in others`);
  }
});
