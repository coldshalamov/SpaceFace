// A BatchedMesh keeps its compiled program between frames. The vendored renderer once read
// `object.colorTexture`, which BatchedMesh never defines (it stores `_colorsTexture`), so every
// uncoloured batch re-selected its program on every draw in every pass. Guard the field name.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from '../vendor/three.module.js';
import { writeCrowdPart } from '../src/render/instanceLayer/instanceLayer.js';

const renderer = readFileSync(new URL('../vendor/three.module.js', import.meta.url), 'utf8');
const core = readFileSync(new URL('../vendor/three.core.js', import.meta.url), 'utf8');

test('the program-change check reads the colour texture field BatchedMesh actually has', () => {
  assert.ok(core.includes('this._colorsTexture = null'), 'BatchedMesh stores its colours in _colorsTexture');
  const checks = renderer.match(/materialProperties\.batchingColor === (?:true|false) && object\.\w+ [!=]== null/g) || [];
  assert.equal(checks.length, 2, 'both batching-colour program checks are present');
  for (const line of checks) assert.ok(line.includes('object._colorsTexture'), `reads _colorsTexture: ${line}`);
  assert.ok(!/object\.colorTexture\b/.test(renderer), 'no read of the undefined object.colorTexture remains');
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
    range: { revision: 1, poseStart: Infinity, poseEnd: 0 }, revision: 1, poseChanged: true, leaf: { matrixWorld },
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
