// Program coverage is recorded against the live materials and geometry.
import assert from 'node:assert/strict';
import test from 'node:test';

import * as THREE from 'three';

import {
  canonicalProgramSpecimenSignature, canonicalizeAuthoredProgramState, canonicalProgramsLinked,
  clearCanonicalProgramSpecimens, noteCanonicalProgramsLinked,
} from '../src/render/programCanon.js';

function geometryWith(attributes = {}) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3));
  for (const [name, itemSize] of Object.entries(attributes)) {
    geometry.setAttribute(name, new THREE.BufferAttribute(new Float32Array(3 * itemSize), itemSize));
  }
  return geometry;
}

function rootWith(object) {
  const root = new THREE.Group();
  root.add(object);
  return root;
}

test('admission covers later equivalent finishes without attaching synthetic meshes', () => {
  clearCanonicalProgramSpecimens();
  const first = new THREE.MeshStandardMaterial({ name: 'SF_SpecimenTest_B' });
  first.emissiveMap = new THREE.Texture();
  const second = new THREE.MeshStandardMaterial({ name: 'SF_SpecimenTest_B2' });
  second.emissiveMap = new THREE.Texture(); // same feature set, different color/texture identity
  second.emissive.setRGB(1, 0, 0);

  const a = rootWith(new THREE.Mesh(geometryWith(), first));
  const b = rootWith(new THREE.Mesh(geometryWith(), second));
  canonicalizeAuthoredProgramState(a, { retainPrograms: true });
  canonicalizeAuthoredProgramState(b, { retainPrograms: true });
  assert.equal(a.children.length, 1);
  assert.equal(b.children.length, 1);
  assert.equal(canonicalProgramsLinked(b), false, 'merely preparing a root cannot imply a link');
  noteCanonicalProgramsLinked(a);
  assert.equal(canonicalProgramsLinked(b), true);
  clearCanonicalProgramSpecimens();
  assert.equal(canonicalProgramsLinked(b), false);
});

test('key axes split signatures: side, hooks, and geometry attributes', () => {
  const front = new THREE.MeshStandardMaterial({ name: 'SF_SpecimenTest_C' });
  const double = new THREE.MeshStandardMaterial({ name: 'SF_SpecimenTest_C' });
  double.side = THREE.DoubleSide;

  const hooked = new THREE.MeshStandardMaterial({ name: 'SF_SpecimenTest_C' });
  const hook = (shader) => shader;
  hooked.onBeforeCompile = hook;
  hooked.customProgramCacheKey = () => 'spaceface-surface-breakup:test';
  hooked.defines = { STANDARD: '', EXTRA: '1' };

  const plain = geometryWith({ normal: 3 });
  const tangented = geometryWith({ normal: 3, tangent: 4 });
  const vertexColored = geometryWith({ normal: 3, color: 4 });

  const root = new THREE.Group();
  root.add(
    new THREE.Mesh(plain, front),
    new THREE.Mesh(geometryWith({ normal: 3 }), double),
    new THREE.Mesh(geometryWith({ normal: 3 }), hooked),
    new THREE.Mesh(tangented, new THREE.MeshStandardMaterial({ name: 'SF_SpecimenTest_C' })),
    new THREE.Mesh(vertexColored, (() => {
      const m = new THREE.MeshStandardMaterial({ name: 'SF_SpecimenTest_C' });
      m.vertexColors = true;
      return m;
    })()),
  );

  canonicalizeAuthoredProgramState(root, { retainPrograms: true });
  const signatures = root.children.map(mesh => canonicalProgramSpecimenSignature(mesh.material, mesh));
  assert.equal(new Set(signatures).size, 5);
  assert.equal(root.children.length, 5);
  assert.equal(root.children[2].material, hooked);
  assert.equal(hooked.onBeforeCompile, hook);
  assert.deepEqual(hooked.defines, { STANDARD: '', EXTRA: '1' });
});

test('retention includes material arrays, skinned and instanced carriers', () => {
  const arrayedD1 = new THREE.MeshStandardMaterial({ name: 'SF_SpecimenTest_D1' });
  arrayedD1.roughnessMap = new THREE.Texture(); // keep its signature distinct from plain carriers
  const arrayed = new THREE.Mesh(
    geometryWith({ normal: 3, uv: 2 }),
    [arrayedD1, new THREE.MeshPhysicalMaterial({ name: 'SF_SpecimenTest_D2' })],
  );
  const skinned = new THREE.SkinnedMesh(
    geometryWith({ normal: 3, skinIndex: 4, skinWeight: 4 }),
    new THREE.MeshStandardMaterial({ name: 'SF_SpecimenTest_D3' }),
  );
  const instanced = new THREE.InstancedMesh(
    geometryWith({ normal: 3 }),
    new THREE.MeshStandardMaterial({ name: 'SF_SpecimenTest_D4' }), 2,
  );
  instanced.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(6), 3);

  const root = rootWith(arrayed);
  root.add(skinned, instanced);
  canonicalizeAuthoredProgramState(root, { retainPrograms: true });
  assert.equal(root.children.length, 3);
  for (const m of [...arrayed.material, skinned.material, instanced.material]) {
    assert.equal(m.sfRetainFlightProgram, true);
  }
  noteCanonicalProgramsLinked(root);
  assert.equal(canonicalProgramsLinked(root), true);
  instanced.instanceColor = null;
  assert.equal(canonicalProgramsLinked(root), false, 'dropping instance colours changes the program');
});
