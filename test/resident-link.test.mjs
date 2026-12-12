import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { prepareOpeningActors } from '../src/render/openingAdmission.js';
import { compilePipelinesContextSafe } from '../src/render/pipelineReadiness.js';
import { touchSubjectOnExactTarget, invalidateResidencyContextGeneration } from '../src/render/residencyManager.js';
import {
  canonicalProgramsLinked, clearCanonicalProgramSpecimens, mountCanonicalProgramSpecimens,
  noteCanonicalProgramsLinked, settleCanonicalProgramSpecimens,
} from '../src/render/programCanon.js';

test('an observed exact draw still needs the selected map version and a successful link', () => {
  const map = new THREE.Texture({ width: 1, height: 1, complete: true });
  map.needsUpdate = true;
  const material = new THREE.MeshStandardMaterial({ map, name: 'Hitch' });
  const hull = new THREE.Mesh(new THREE.BoxGeometry(), material);
  const scene = new THREE.Scene();
  scene.add(hull);
  const camera = new THREE.PerspectiveCamera();
  const program = { name: 'paint', program: {}, isReady: () => true };
  const upload = { __webglTexture: {}, __version: map.version - 1 };
  const renderer = {
    isWebGLRenderer: true, info: { render: { calls: 0 } },
    properties: { get: item => item === map ? upload : { currentProgram: program } },
    getRenderTarget: () => null, setRenderTarget() {},
    render() { this.renderBufferDirect(camera, scene, hull.geometry, material, hull, null); },
    renderBufferDirect() { this.info.render.calls++; },
  };
  const touch = () => touchSubjectOnExactTarget(renderer, null, hull, camera, scene);
  assert.match(touch().reason, /Hitch.map: not-uploaded/);
  upload.__version = map.version;
  program.diagnostics = { runnable: false };
  assert.match(touch().reason, /shader link failed: paint/);
  program.diagnostics = { runnable: true };
  assert.deepEqual(touch().drawnLeafIds, [hull.uuid]);
});

test('a compile completing after loss cannot publish its actor or re-pin old links', async () => {
  const actor = { id: 8, type: 'ship', occupantGeneration: 3 };
  const scene = new THREE.Scene();
  const root = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
  scene.add(root);
  Object.assign(root.userData, { presentationEntityId: 8, presentationOccupantGeneration: 3,
    authoredAssetState: 'authored-prepared' });
  const meshes = new Map([[8, root]]);
  let shows = 0;
  let release;
  let started;
  const compiling = new Promise(resolve => { started = resolve; });
  const renderer = { compileAsync: () => new Promise(resolve => { release = resolve; started(); }) };
  let receipt;
  const options = {
    width: 1, scene, meshes, requiresExactLife: () => true, resolve: () => actor, active: () => true,
    request: async () => {}, retryable: () => false,
    async admit() {
      const mount = mountCanonicalProgramSpecimens(root);
      receipt = await compilePipelinesContextSafe(renderer, root, null, scene);
      settleCanonicalProgramSpecimens(root, mount);
      noteCanonicalProgramsLinked(root);
    },
    publish() { shows++; return true; },
  };
  const pending = prepareOpeningActors([actor], options);
  await compiling;
  invalidateResidencyContextGeneration();
  clearCanonicalProgramSpecimens();
  release({});
  await assert.rejects(pending, /superseded/);
  assert.equal(receipt.contextLost, true);
  assert.equal(canonicalProgramsLinked(root), false);
  assert.equal(shows, 0);
  renderer.compileAsync = async () => ({});
  await prepareOpeningActors([actor], options);
  assert.ok(canonicalProgramsLinked(root));
  assert.equal(shows, 1);
  assert.equal(meshes.get(8), root, 'the fitted model is retained');
  clearCanonicalProgramSpecimens();
});
