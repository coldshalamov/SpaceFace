import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import {
  createFoundryExactViewProjection, foundryExactViewSlotLimit,
} from '../src/render/worker/pictureAuthoredActors.js';

test('Foundry exact color uses current camera and authored pose in the assigned slot', () => {
  const slotLimit = capacity => foundryExactViewSlotLimit({ getParameter: () => capacity });
  assert.equal(slotLimit(128), 0);
  assert.equal(slotLimit(140), 3);
  assert.equal(slotLimit(256), 8);
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(4, 6, 9);
  camera.updateMatrixWorld(true);
  const a = new THREE.Mesh();
  const b = new THREE.Mesh();
  a.position.x = 2;
  b.position.z = -4;
  const mesh = new THREE.Mesh();
  const view = createFoundryExactViewProjection(camera, 3);
  const candidate = visit => { visit(a, mesh, 2); visit(b, mesh, 0); };
  assert.equal(view.prepare(mesh, visit => { visit(a, mesh, 3); visit(b, mesh, 0); }), false);
  const original = mesh.material.customProgramCacheKey();
  assert.equal(view.prepare(mesh, candidate), true);
  assert.notEqual(mesh.material.customProgramCacheKey(), original);
  const shader = { uniforms: {}, vertexShader: '#include <project_vertex>\n#include <worldpos_vertex>' };
  mesh.material.onBeforeCompile(shader);
  const rows = shader.uniforms.sfDirectModelViews.value;
  assert.match(shader.vertexShader, /sfDirectModelViews\[int\(getIndirectIndex\(gl_DrawID\)\)\]/);
  assert.match(shader.vertexShader, /#include <worldpos_vertex>/);
  const expected = source => new THREE.Matrix4().multiplyMatrices(camera.matrixWorldInverse, source.matrixWorld);
  assert.deepEqual(rows[2], expected(a));
  assert.deepEqual(rows[0], expected(b));

  camera.position.x += 2;
  camera.updateMatrixWorld(true);
  assert.equal(view.sync({ visitActiveSources: candidate }), true);
  assert.deepEqual(rows[2], expected(a));
  assert.deepEqual(rows[0], expected(b));

  const unchanged = rows[0].clone();
  a.position.z += 5;
  a.updateMatrixWorld(true);
  assert.equal(view.sync({ visitActiveSources: candidate }), true);
  assert.deepEqual(rows[2], expected(a));
  assert.deepEqual(rows[0], unchanged);
  assert.equal(view.sync({ visitActiveSources: visit => visit(new THREE.Mesh(), mesh, 2) }), false);
});
