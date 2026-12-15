import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { displayFixture } from './helpers/displaySample.mjs';
import { render } from '../src/render/renderer.js';
import { beginFrameRecord } from '../src/render/presentedFrameRecord.js';
import { createAsteroidInstancePool, registerAsteroidBaseLeaf, submitAsteroidPose }
  from '../src/render/instanceLayer/instanceLayer.js';
import { createAsteroidMotionTracker } from '../src/render/asteroidMotionPresentation.js';
import { hullHitFlashBook, syncHullHitFlash } from '../src/render/hullHitFlash.js';
import { StatusMatterVfx } from '../src/render/vfx/statusMatterVfx.js';
import { createSurfaceMaterial } from '../src/render/instanceLayer/instanceAppearance.js';
import { installIllustratedSurface } from '../src/render/illustratedSurface.js';

test('a shared environment texture keeps authored and scene reflection intensity programs distinct', t => {
  const scene = new THREE.Scene();
  scene.environment = new THREE.Texture();
  scene.environment.mapping = THREE.CubeUVReflectionMapping;
  t.after(() => scene.environment.dispose());
  const make = envMap => {
    const source = new THREE.MeshStandardMaterial({ envMap, envMapIntensity: 0.4 });
    installIllustratedSurface(source);
    const material = createSurfaceMaterial(source);
    t.after(() => { source.dispose(); material.dispose(); });
    // Three resolves the same PMREM and chooses its program key before the hook runs.
    assert.strictEqual(material.envMap || scene.environment, scene.environment);
    const key = material.customProgramCacheKey();
    const shader = { ...THREE.ShaderLib.physical, uniforms: {} };
    material.onBeforeCompile(shader, {});
    return { key, fragment: shader.fragmentShader };
  };
  const inherited = make(null), authored = make(scene.environment);
  assert.match(inherited.fragment, /envMapIntensity \* vBodyFinish\.z \* sfLookSceneEnv/);
  assert.match(authored.fragment, /envMapIntensity \* 1\.0 \* sfLookSceneEnv/);
  assert.notEqual(authored.key, inherited.key, 'the first hull drawn cannot select the other intensity expression');
});

test('only moving members reproject, while flash, frost and shoves reach the drawn slot', t => {
  const { display, publish } = displayFixture();
  const scene = new THREE.Scene(), pool = createAsteroidInstancePool(scene);
  const fx = new StatusMatterVfx(scene), tracker = createAsteroidMotionTracker();
  t.after(() => { tracker.releaseEntityMesh(5); fx.dispose(); pool.dispose(); display.dispose(); });
  const geometry = new THREE.IcosahedronGeometry(1), material = new THREE.MeshStandardMaterial();
  const state = { entities: new Map(), render: { meshes: new Map() }, tick: 0, simTime: 0 };
  const owner = { state, cam: {}, _asteroidInstancePool: pool, _asteroidInstanceSyncOptions: {},
    _entityFrame: { asteroids: [] }, _presentationWorld: { consumeAsteroidDirty: () => false },
    _frameMembrane: { origin: { x: 0, z: 0 } }, _syncWorldPresentationTableMeshes() {} };
  const rocks = [5, 6, 7].map(id => {
    const body = { id, occupantGeneration: 1, alive: true, type: 'asteroid', radius: 1,
      pos: { x: 4 * id, y: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, data: {} };
    const root = new THREE.Group(), leaf = new THREE.Mesh(geometry, material);
    leaf.userData.asteroidInstanceTypeId = 'ast_common_rock';
    root.userData.asteroidInstanceBody = leaf;
    root.userData.presentationOccupantGeneration = 1;
    root.add(leaf); scene.add(root);
    state.entities.set(id, body); state.render.meshes.set(id, root);
    assert.ok(registerAsteroidBaseLeaf(pool, body, root));
    return body;
  });
  const root = state.render.meshes.get(5);
  const sync = () => render._syncAsteroidInstanceSubmission.call(owner);
  const advance = () => {
    state.simTime = ++state.tick / 60;
    publish(rocks, state.simTime);
    beginFrameRecord(state, 1, display, 0, 0);
    for (const [id, mesh] of state.render.meshes) render._rockTablePosition.call(owner, id, mesh);
    return sync();
  };
  assert.equal(advance().matrixEvaluations, 3);
  const batch = pool.variants[0].mesh;
  assert.equal(advance().matrixEvaluations, 0, 'clock changes alone do not reproject the field');
  hullHitFlashBook.noteHit(5, state.simTime, 1, 1);
  syncHullHitFlash(5, root, state.simTime);
  state.combat = { entities: { 5: { statuses: { status_cryo_lock: { stacks: 2, expiresTick: 80 } } } } };
  assert.ok(fx.touchStatus({ entityId: 5, statusId: 'status_cryo_lock' }, state));
  fx.update(state);
  assert.equal(sync().matrixEvaluations, 0);
  assert.ok(batch.instanceColor.getY(0) < 0 && batch.instanceColor.getZ(0) < 0);
  assert.deepEqual(Array.from(batch.instanceColor.array.slice(3, 9)), [1, 1, 1, 1, 1, 1]);
  assert.equal(syncHullHitFlash(5, root, state.simTime + .2), 0);
  delete state.combat.entities[5].statuses.status_cryo_lock;
  fx.update(state);
  rocks[1].pos.x = 25;
  assert.equal(advance().matrixEvaluations, 1);
  assert.deepEqual(Array.from(batch.instanceColor.array.slice(0, 3)), [1, 1, 1]);
  assert.equal(batch.instanceMatrix.array[28], 25);
  const pose = tracker.updateAsteroidMotion(rocks[0], root, state.simTime, 1 / 60, { instancePool: pool });
  submitAsteroidPose(pool, pose.body, pose);
  assert.equal(sync().matrixEvaluations, 1, 'local tumble remains independently live');
  assert.notEqual(batch.instanceMatrix.array[1], 0);
});
