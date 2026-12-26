import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  compileScenePipelinesForRenderTarget, createUnreadyDrawableGuard, flightTablePending, precompileFlightTable,
  prepareFlightPrograms, recordMountedRootForUnreadyScan,
} from '../src/render/pipelineReadiness.js';
import { installShaderLinkReporter } from '../src/render/shaderLinkReporter.js';
import { submitFlightUpload } from '../src/render/gpuQueuePace.js';

test('a newly mounted flight draw binds immediately after reveal on a serial driver', () => {
  const scene = new THREE.Scene();
  const root = new THREE.Group();
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
  scene.add(root);
  let draws = 0;
  const draw = () => { draws++; };
  const renderer = {
    info: { programs: [] }, properties: new WeakMap(), renderBufferDirect: draw,
    userData: {
      spacefacePendingPipelineSubjects: new Set(),
      spacefaceQueuePipelineAdmission() { assert.fail('no after-present admission'); },
    },
  };
  let revealed = false;
  const guard = createUnreadyDrawableGuard(renderer, { isRevealed: () => revealed, disarmOnSettle: true });
  guard.hide(scene);
  guard.restore();
  revealed = true;
  root.add(mesh);
  recordMountedRootForUnreadyScan(mesh);
  const layers = mesh.layers.mask;
  guard.hide(scene);
  assert.equal(renderer.renderBufferDirect, draw);
  scene.traverseVisible(object => {
    if (object.isMesh && object.layers.mask === layers) {
      renderer.renderBufferDirect(null, scene, mesh.geometry, mesh.material, mesh);
    }
  });
  guard.restore();
  assert.equal(draws, 1);
  assert.equal(mesh.parent, root);
});

test('serial table, target slices, status, reflection and uploads take one device budget with no frame', async t => {
  let turn = 0, target = 'frame';
  const turns = [[]];
  const timeout = globalThis.setTimeout;
  t.mock.method(globalThis, 'setTimeout', (fn, ...args) => timeout((...params) => {
    turns[++turn] = [];
    fn(...params);
  }, ...args));
  const issued = [];
  const charge = kind => turns[turn].push(kind);
  const canvas = new EventTarget();
  const gl = {
    canvas, LINK_STATUS: 0x8b82, getExtension: () => null, isContextLost: () => false,
    finish: () => assert.fail('no serial GPU wait'),
    getProgramParameter(handle, key) {
      assert.equal(key, gl.LINK_STATUS, 'serial drivers have no completion query');
      assert.ok(turn > handle.issued, 'no link read inside its issuing task');
      assert.equal(target, 'frame');
      charge('status');
      return true;
    },
  };
  const makeProgram = () => {
    charge('issue');
    const program = {
      program: { issued: turn }, getAttributes() {},
      getUniforms() { charge('reflection'); },
    };
    renderer.info.programs.push(program);
    return program;
  };
  const renderer = {
    info: { programs: [] }, debug: {}, properties: new WeakMap(), domElement: canvas,
    getContext: () => gl, extensions: { get: () => null },
    getRenderTarget: () => target, setRenderTarget: value => { target = value; },
    spacefaceProgramFactory: { declaredPrograms: () => Array.from({ length: 19 }, (_, i) => i) },
    compileFlightPrograms(recipes, first) {
      assert.equal(target, 'frame');
      assert.equal(first, issued.length);
      issued.push(...recipes);
      return recipes.map(makeProgram);
    },
    compile(view, camera, scene, programs) {
      assert.ok(target === 'flight' || target === 'preview');
      view.traverse(() => programs.add(makeProgram()));
      return new Set();
    },
    compileAsync: () => assert.fail('the owned renderer issues synchronously'),
  };
  renderer.compile.collectsPrograms = true;
  installShaderLinkReporter(renderer);
  const upload = () => submitFlightUpload(renderer, () => {
    assert.equal(target, 'frame');
    charge('upload');
  }, 2 * 1024 * 1024);
  const first = upload();
  const table = precompileFlightTable(renderer, {});
  const draws = Array.from({ length: 17 }, () => new THREE.Mesh());
  const cook = prepareFlightPrograms(renderer, 'flight', {}, new THREE.Scene(), draws, { upload });
  const preview = compileScenePipelinesForRenderTarget(renderer, 'preview', new THREE.Mesh(), {}, {});
  assert.deepEqual(turns[0], [], 'new issues queue behind the upload');
  assert.equal(target, 'frame');
  const [, ready, prepared] = await Promise.all([first, table, cook, preview]);
  assert.equal(target, 'frame');
  assert.equal(ready.size, 19);
  assert.equal(prepared.bindings, draws.length);
  assert.deepEqual(issued, Array.from({ length: 19 }, (_, i) => i));
  const events = turns.flat();
  assert.equal(events.filter(kind => kind === 'issue').length, 37);
  assert.equal(events.filter(kind => kind === 'reflection').length, 36);
  assert.equal(events.filter(kind => kind === 'status').length, 36);
  assert.equal(events.filter(kind => kind === 'upload').length, 2);
  for (const batch of turns) {
    assert.ok(batch.length <= 8, batch.join(','));
    if (batch.includes('upload')) assert.equal(batch.at(-1), 'upload', 'a full map ends this turn');
  }
});

test('loss and restore between turns reject waiting uploads and target slices even with the same GL object', async () => {
  const canvas = new EventTarget();
  const gl = { canvas, isContextLost: () => false };
  const renderer = {
    info: { programs: [] }, domElement: canvas, properties: new WeakMap(),
    getContext: () => gl, getRenderTarget: () => null,
    spacefaceProgramFactory: { declaredPrograms: () => [{}] },
    compileFlightPrograms() {
      const program = { program: {}, isReady: () => true, getUniforms() {} };
      this.info.programs.push(program);
      return [program];
    },
    setRenderTarget: () => assert.fail('retired target bound'),
    compile: () => assert.fail('retired issue ran'),
  };
  const upload = submitFlightUpload(renderer, () => assert.fail('retired upload ran'));
  const render = {};
  const retired = precompileFlightTable(renderer, render);
  const binding = prepareFlightPrograms(renderer, 'flight', {}, {}, [new THREE.Mesh()]);
  canvas.dispatchEvent(new Event('webglcontextlost'));
  canvas.dispatchEvent(new Event('webglcontextrestored'));
  const fresh = precompileFlightTable(renderer, render);
  assert.notEqual(fresh, retired);
  await Promise.all([
    assert.rejects(retired, { code: 'GPU_CONTEXT_LOST' }),
    assert.rejects(upload, { name: 'AbortError' }),
    assert.rejects(binding, { code: 'GPU_CONTEXT_LOST' }),
  ]);
  assert.equal(flightTablePending(renderer), true);
  assert.equal((await fresh).size, 1);
  assert.equal(renderer.info.programs.length, 1, 'only the new generation may issue recipes');
  assert.equal(flightTablePending(renderer), false);
  assert.equal(await submitFlightUpload(renderer, () => 'fresh'), 'fresh');
});

test('issue slices keep the caller pacing between device turns', async () => {
  const gl = { canvas: new EventTarget(), isContextLost: () => false };
  let issued = 0;
  const pauses = [];
  const renderer = {
    info: { programs: [] }, domElement: gl.canvas, properties: new WeakMap(), getContext: () => gl,
    getRenderTarget: () => null, setRenderTarget() {},
    compile(view) { view.traverse(() => issued++); },
  };
  renderer.compile.collectsPrograms = true;
  const draws = Array.from({ length: 30 }, () => new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial()));
  await prepareFlightPrograms(renderer, null, {}, {}, draws, { yieldToMain: async () => { pauses.push(issued); } });
  assert.equal(issued, 30);
  // Start under the three-link cap. This adapter returns no pending programs,
  // so the remaining cache hits use the eight-unit device turns.
  assert.deepEqual(pauses, [3, 11, 19, 27], 'yield between submissions, never after the final draw');
});
