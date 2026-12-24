// A BatchedMesh keeps its compiled program between frames. The vendored renderer once read
// `object.colorTexture`, which BatchedMesh never defines (it stores `_colorsTexture`), so every
// uncoloured batch re-selected its program on every draw in every pass. Guard the field name.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from '../vendor/three.module.js';
import { writeCrowdPart } from '../src/render/instanceLayer/instanceLayer.js';
import { createRowPublisher } from '../src/render/dynamicBufferRanges.js';

const renderer = readFileSync(new URL('../vendor/three.module.js', import.meta.url), 'utf8');
test('changing the batch colour layout selects a program exactly once in either direction', () => {
  const start = renderer.indexOf('function vertexInputsChanged(');
  const end = renderer.indexOf('function setProgram(', start);
  const changed = Function(renderer.slice(start, end) + '; return vertexInputsChanged;')();
  const mesh = new THREE.BatchedMesh(1, 24, 36, new THREE.MeshBasicMaterial());
  mesh.addInstance(mesh.addGeometry(new THREE.BoxGeometry()));
  const bound = {
    batching: true, batchingColor: false, instancing: false, instancingColor: false,
    vertexAlphas: false, skinning: false, vertexTangents: false, morphTargets: false,
    morphNormals: false, morphColors: false, morphTargetsCount: 0,
  };
  const redraw = () => changed(bound, mesh.material, mesh, mesh.geometry);
  assert.equal(redraw(), false);
  mesh.setColorAt(0, new THREE.Color(0xff0000));
  assert.equal(redraw(), true);
  bound.batchingColor = true;
  assert.equal(redraw(), false);
  const plain = new THREE.BatchedMesh(1, 24, 36, mesh.material);
  plain.addGeometry(new THREE.BoxGeometry());
  assert.equal(changed(bound, plain.material, plain, plain.geometry), true);
  bound.batchingColor = false;
  assert.equal(changed(bound, plain.material, plain, plain.geometry), false);
});

test('hull parts share batch-space bounds across passes while each camera culls independently', () => {
  const mesh = new THREE.BatchedMesh(2, 48, 72, new THREE.MeshBasicMaterial());
  const box = new THREE.BoxGeometry();
  const a = mesh.addGeometry(box);
  const b = mesh.addGeometry(box.clone().translate(20, 0, 0));
  mesh.addInstance(a);
  mesh.addInstance(b);
  mesh.sortObjects = false;
  mesh._sfBatchBounds = [];
  const view = new THREE.OrthographicCamera(-5, 5, 5, -5, 0.1, 50);
  view.position.z = 10;
  view.updateMatrixWorld();
  const light = view.clone();
  light.position.x = 20;
  light.updateMatrixWorld();
  let solves = 0;
  const read = mesh.getMatrixAt;
  mesh.getMatrixAt = function (...args) { solves++; return read.apply(this, args); };
  function ids(shadow = false) {
    if (shadow) mesh.onBeforeShadow(null, mesh, view, light, mesh.geometry, mesh.material);
    else mesh.onBeforeRender(null, null, view, mesh.geometry, mesh.material);
    return [...mesh._indirectTexture.image.data.slice(0, mesh._multiDrawCount)];
  }
  assert.deepEqual(ids(), [0]);
  assert.deepEqual(ids(true), [1]);
  assert.deepEqual(ids(), [0]);
  assert.equal(solves, 2, 'only one transform per visible seat across all cameras');

  const matrixWorld = new THREE.Matrix4().makeTranslation(20, 0, 0);
  writeCrowdPart(mesh, 0, {
    range: { revision: 1, poses: createRowPublisher(mesh._matricesTexture, 16) },
    revision: 1, poseChanged: true, leaf: { matrixWorld },
  });
  assert.deepEqual(ids(), []);
  assert.deepEqual(ids(true), [0, 1]);
  assert.equal(solves, 3, 'only the moved crowd part was solved again');

  mesh.setMatrixAt(0, new THREE.Matrix4());
  mesh.setGeometryIdAt(1, a);
  assert.deepEqual(ids(), [0, 1]);
  assert.equal(solves, 5);
  mesh.setGeometryAt(a, box.clone().translate(20, 0, 0));
  assert.deepEqual(ids(), []);
  mesh.sortObjects = true;
  mesh.customSort = list => list.reverse();
  assert.deepEqual(ids(true), [1, 0]);
  assert.equal(solves, 7, 'replacing a geometry refreshes all its users exactly once');
});
