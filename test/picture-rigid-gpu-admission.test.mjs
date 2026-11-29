import assert from 'node:assert/strict';
import test from 'node:test';
import {
  BatchedMesh, BoxGeometry, DirectionalLight, FogExp2, Group, InstancedMesh, Mesh, MeshBasicMaterial,
  MeshDepthMaterial, MeshNormalMaterial, PCFShadowMap, PerspectiveCamera, PointLight, Scene,
  WebGLRenderTarget,
} from 'three';
import { stampGeometryGpuResident } from '../src/render/residencyManager.js';
import { createPictureGpuAdmission } from '../src/render/worker/pictureGpuAdmission.js';

function fixture({ ao = true, fault } = {}) {
  const scene = new Scene();
  const camera = new PerspectiveCamera();
  const root = new BatchedMesh(2, 48, 72, new MeshBasicMaterial());
  const geometry = new BoxGeometry();
  const geometryId = root.addGeometry(geometry);
  root.addInstance(geometryId);
  root.addInstance(geometryId);
  root.visible = false;
  scene.add(root);
  stampGeometryGpuResident(root.geometry);
  const graph = {
    options: { ao },
    sceneTarget: new WebGLRenderTarget(16, 16),
    normalTarget: new WebGLRenderTarget(16, 16),
    normalMaterial: new MeshNormalMaterial(),
  };
  const previousTarget = new WebGLRenderTarget(16, 16);
  const wrongTarget = new WebGLRenderTarget(16, 16);
  let target = previousTarget;
  let face = 2, level = 1;
  let lost = false;
  const events = [];
  const records = new Map();
  const batchProgram = {
    program: {}, isReady: () => true,
    getUniforms: () => ({ map: { batchingTexture: {}, batchingIdTexture: {} } }),
  };
  const directProgram = {
    program: {}, isReady: () => true, getUniforms: () => ({ map: {} }),
  };
  const gl = { isContextLost: () => lost };
  const renderer = {
    getContext: () => gl,
    extensions: { get: () => ({}) },
    info: { programs: [batchProgram, directProgram], render: { calls: 0 } },
    properties: { get: material => records.get(material) },
    getRenderTarget: () => target,
    getActiveCubeFace: () => face,
    getActiveMipmapLevel: () => level,
    setRenderTarget(value, activeFace = 0, activeLevel = 0) {
      target = value;
      face = activeFace;
      level = activeLevel;
    },
    initTexture() {},
    compile(object) {
      assert.equal(object, root);
      assert.equal(root.visible, false);
      records.set(object.material, { currentProgram: batchProgram });
      events.push(['compile', target, object.material]);
      return new Set([object.material]);
    },
    render() {
      const normal = this.__sfGraphNormalPass === true;
      const material = normal && fault !== 'wrong-override' ? scene.overrideMaterial : root.material;
      const program = normal && (fault === 'plain-program' || fault === 'pending-exact-program')
        ? directProgram : batchProgram;
      assert.equal(root.visible, true);
      assert.equal(root.parent, scene);
      root._multiDrawCount = 2;
      if (normal && fault === 'wrong-target') target = wrongTarget;
      this.renderBufferDirect(camera, scene, root.geometry, material, root, null, program);
      if (normal && fault === 'replace-target') graph.normalTarget = wrongTarget;
      if (normal && fault === 'resize-target') graph.normalTarget.setSize(32, 32);
      if (normal && fault === 'lost-context') lost = true;
      if (normal && fault === 'throw') throw new Error('normal submission failed');
    },
    renderBufferDirect(_camera, _scene, _geometry, material, object, _group, program) {
      if (this.__sfDeferSelectedProgram(program, object, material)) return false;
      events.push(['draw', target, material]);
      this.info.render.calls++;
    },
  };
  const signal = new AbortController().signal;
  const admission = createPictureGpuAdmission({ renderer, scene, camera, graph, signal });
  function restored() {
    assert.equal(target, previousTarget);
    assert.equal(face, 2);
    assert.equal(level, 1);
    assert.equal(scene.overrideMaterial, null);
    assert.equal(Object.hasOwn(renderer, '__sfGraphNormalPass'), false);
    assert.equal(root.visible, false);
    assert.equal(root.material.isMeshBasicMaterial, true);
    assert.equal(root.parent, scene);
  }
  return { admission, scene, root, renderer, graph, events, batchProgram, directProgram, restored };
}

test('opt-in worker compilation stages native PCF for both direct and count-zero package twins', async () => {
  const scene = new Scene();
  scene.fog = new FogExp2(0, 0.005);
  const key = new DirectionalLight();
  key.castShadow = true;
  const excluded = new Group();
  excluded.visible = false;
  excluded.add(new PointLight());
  scene.add(key, new PointLight(), excluded);
  const root = new Group();
  root.visible = false;
  scene.add(root);
  const geometry = new BoxGeometry();
  const material = new MeshBasicMaterial();
  const direct = new Mesh(geometry, material);
  const twin = new InstancedMesh(geometry, material, 1);
  twin.count = 0;
  root.add(direct, twin);
  const color = { program: {}, isReady: () => true, getUniforms() {} };
  const depth = [false, true].map(instanced => ({ program: {}, cacheKey: `depth:${instanced}`,
    isReady: () => true, getUniforms() {} }));
  const depthMaterial = new MeshDepthMaterial();
  const properties = new Map();
  const graph = { sceneTarget: new WebGLRenderTarget(16, 16) };
  let target = new WebGLRenderTarget(8, 8);
  const originalTarget = target;
  let face = 2, mip = 1;
  const gl = { isContextLost: () => false };
  const seen = [];
  const renderer = {
    getContext: () => gl, extensions: { get: () => ({}) },
    properties, info: { render: { calls: 0 }, programs: [color, ...depth] },
    shadowMap: { type: PCFShadowMap, enabled: true, needsUpdate: false },
    getRenderTarget: () => target, getActiveCubeFace: () => face, getActiveMipmapLevel: () => mip,
    setRenderTarget(value, nextFace = 0, nextMip = 0) { target = value; face = nextFace; mip = nextMip; },
    compile(object) {
      assert.equal(object, root);
      properties.set(material, { currentProgram: color });
      return new Set([material]);
    },
    render(staging, camera) {
      assert.notEqual(staging, scene);
      assert.equal(staging.fog, scene.fog);
      assert.equal(staging.children.filter(object => object.isPointLight).length, 1);
      if (!this.shadowMap.enabled) return;
      for (const object of staging.children.filter(child => child.isMesh)) {
        assert.equal(object.geometry, geometry);
        assert.equal(object.material, material);
        assert.notEqual(object, direct);
        assert.notEqual(object, twin);
        assert.equal(twin.count, 0);
        assert.equal(twin.parent, root);
        assert.equal(root.visible, false);
        if (object.isInstancedMesh) assert.equal(object.count, 1);
        const program = depth[object.isInstancedMesh ? 1 : 0];
        properties.set(depthMaterial, { currentProgram: program });
        this.renderBufferDirect(camera, null, object.geometry, depthMaterial, object);
        seen.push(program.cacheKey);
      }
    },
    renderBufferDirect() { this.info.render.calls++; },
  };
  const controller = new AbortController();
  const admission = createPictureGpuAdmission({ renderer, scene, graph, camera: new PerspectiveCamera(),
    signal: controller.signal, shadowLight: key });
  try {
    const result = await admission.compileObjectPipelines(root);
    assert.deepEqual(result, { skipped: false, programs: 1, shadowDepth: { skipped: false, subjects: 2, programs: 2 } });
    assert.deepEqual(seen, ['depth:false', 'depth:true']);
    assert.equal(renderer.shadowMap.needsUpdate, false);
    assert.equal(renderer.shadowMap.enabled, true);
    assert.equal(target, originalTarget);
    assert.equal(face, 2);
    assert.equal(mip, 1);
    assert.equal(key.parent, scene);
  } finally {
    controller.abort();
    for (const resource of [graph.sceneTarget, originalTarget, geometry, material, depthMaterial, twin]) resource.dispose();
  }
});

test('opt-in normal compile matches empty-light replay and restores state before link or cancellation', async () => {
  const scene = new Scene();
  scene.fog = new FogExp2(0, 0.005);
  scene.add(new PointLight());
  const root = new Group();
  root.visible = false;
  scene.add(root);
  const geometry = new BoxGeometry();
  const color = new MeshBasicMaterial();
  const optOut = new MeshBasicMaterial({ allowOverride: false });
  const materials = [color, optOut, color, color, color, color];
  const direct = new Mesh(geometry, materials);
  const twin = new InstancedMesh(geometry, color, 1);
  twin.count = 0;
  root.add(direct, twin);
  const graph = { options: { ao: true }, sceneTarget: new WebGLRenderTarget(8, 8),
    normalTarget: new WebGLRenderTarget(8, 8), normalMaterial: new MeshNormalMaterial() };
  const original = new WebGLRenderTarget(8, 8);
  let target = original, face = 2, mip = 1, cancelNormal = false;
  const controller = new AbortController();
  const gl = { isContextLost: () => false };
  const properties = new Map();
  const compiles = [];
  const programs = [];
  const renderer = {
    getContext: () => gl, extensions: { get: () => ({}) },
    properties, info: { programs },
    renderAndCaptureList() {}, renderCapturedList() {},
    getRenderTarget: () => target, getActiveCubeFace: () => face, getActiveMipmapLevel: () => mip,
    setRenderTarget(value, nextFace = 0, nextMip = 0) { target = value; face = nextFace; mip = nextMip; },
    compile(object, _camera, lighting) {
      const isNormal = target === graph.normalTarget;
      assert.equal(lighting.fog, scene.fog);
      const selected = isNormal ? object.material : color;
      if (isNormal) {
        assert.deepEqual(lighting.children, []);
        assert.equal(object.geometry, geometry);
        assert.equal(object.parent, null);
        assert.equal(direct.material, materials);
        assert.equal(twin.count, 0);
        compiles.push([selected, !!object.isInstancedMesh]);
      } else assert.equal(lighting, scene);
      const program = { program: {}, isReady: () => true, getUniforms() {
        assert.equal(target, original);
        assert.equal(face, 2);
        assert.equal(mip, 1);
        assert.equal(root.visible, false);
        assert.equal(root.parent, scene);
        assert.equal(direct.material, materials);
        if (isNormal && cancelNormal) controller.abort();
      } };
      programs.push(program);
      properties.set(selected, { currentProgram: program });
      return new Set([selected]);
    },
  };
  const admission = createPictureGpuAdmission({ renderer, scene, graph, camera: new PerspectiveCamera(),
    signal: controller.signal, prepareNormals: true });
  try {
    assert.deepEqual((await admission.compileObjectPipelines(root)).normals, { skipped: false, subjects: 3, programs: 3 });
    assert.deepEqual(compiles, [[graph.normalMaterial, true], [graph.normalMaterial, false], [optOut, false]]);
    cancelNormal = true;
    assert.deepEqual((await admission.compileObjectPipelines(root)).normals, { skipped: true, reason: 'picture-owner-inactive' });
    assert.equal(target, original);
    assert.equal(direct.material, materials);
    assert.equal(twin.parent, root);
  } finally {
    controller.abort();
    for (const resource of [graph.sceneTarget, graph.normalTarget, graph.normalMaterial, original, geometry, color, optOut, twin]) {
      resource.dispose();
    }
  }
});

test('bolt normal staging uses live light counts with synchronous shadow suppression only', async () => {
  const scene = new Scene();
  const key = new DirectionalLight();
  key.castShadow = true;
  scene.add(key);
  const geometry = new BoxGeometry();
  const material = new MeshBasicMaterial();
  const bolt = new InstancedMesh(geometry, material, 1);
  bolt.count = 0;
  bolt.userData.spacefaceWeaponBoltPool = true;
  scene.add(bolt);
  const graph = { options: { ao: true }, sceneTarget: new WebGLRenderTarget(8, 8),
    normalTarget: new WebGLRenderTarget(8, 8), normalMaterial: new MeshNormalMaterial() };
  const original = new WebGLRenderTarget(8, 8);
  const controller = new AbortController();
  const gl = { isContextLost: () => false };
  let target = original, cancelNormal = false;
  const colorProgram = { program: {}, isReady: () => true, getUniforms() {} };
  const normalProgram = { id: 27, cacheKey: 'bolt-normal-replay', program: {}, isReady: () => true,
    getUniforms() {
      assert.equal(target, original);
      assert.equal(renderer.shadowMap.enabled, true);
      if (cancelNormal) controller.abort();
    } };
  const properties = new Map();
  const renderer = {
    getContext: () => gl, extensions: { get: () => ({}) }, properties,
    info: { programs: [colorProgram, normalProgram] },
    shadowMap: { enabled: true, type: PCFShadowMap },
    renderAndCaptureList() {}, renderCapturedList() {},
    getRenderTarget: () => target, setRenderTarget: value => { target = value; },
    compile(object, _camera, lighting) {
      assert.equal(lighting, scene);
      assert.equal(key.castShadow, true);
      if (target === graph.normalTarget) {
        assert.equal(renderer.shadowMap.enabled, false);
        assert.equal(object.isInstancedMesh, true);
        assert.equal(object.count, 1);
        assert.equal(object.geometry, bolt.geometry);
        assert.equal(object.material, graph.normalMaterial);
        properties.set(object.material, { currentProgram: normalProgram });
      } else {
        assert.equal(target, graph.sceneTarget);
        assert.equal(renderer.shadowMap.enabled, true);
        assert.equal(object, bolt);
        properties.set(object.material, { currentProgram: colorProgram });
      }
      return new Set([object.material]);
    },
  };
  const admission = createPictureGpuAdmission({ renderer, scene, graph, camera: new PerspectiveCamera(),
    signal: controller.signal, prepareNormals: true, traceTimeline: true });
  try {
    assert.deepEqual((await admission.compileObjectPipelines(bolt)).normals, { skipped: false, subjects: 1, programs: 1 });
    const keys = renderer.userData.spacefaceTracedBoltNormalKeys;
    assert.deepEqual(keys, [{ id: 27, cacheKey: 'bolt-normal-replay' }]);
    cancelNormal = true;
    assert.deepEqual((await admission.compileObjectPipelines(bolt)).normals, { skipped: true, reason: 'picture-owner-inactive' });
    assert.equal(renderer.userData.spacefaceTracedBoltNormalKeys, keys);
    assert.equal(renderer.shadowMap.enabled, true);
    assert.equal(target, original);
    assert.equal(bolt.count, 0);
    assert.equal(bolt.material, material);
  } finally {
    controller.abort();
    for (const resource of [graph.sceneTarget, graph.normalTarget, graph.normalMaterial, original, geometry, material, bolt]) {
      resource.dispose();
    }
  }
});

test('rigid admission requires the native batching shader on both graph targets', async () => {
  const { admission, root, graph, events, restored } = fixture();
  assert.equal(await admission.prepareRigidBatch(root), true);
  assert.deepEqual(events, [
    ['compile', graph.sceneTarget, root.material],
    ['draw', graph.sceneTarget, root.material],
    ['compile', graph.normalTarget, graph.normalMaterial],
    ['draw', graph.normalTarget, graph.normalMaterial],
  ]);
  restored();
});

test('rigid admission skips the normal leg when AO is off', async () => {
  const { admission, root, graph, events, restored } = fixture({ ao: false });
  graph.normalTarget = null;
  graph.normalMaterial = null;
  assert.equal(await admission.prepareRigidBatch(root), true);
  assert.deepEqual(events, [
    ['compile', graph.sceneTarget, root.material], ['draw', graph.sceneTarget, root.material],
  ]);
  restored();
});

test('color-only rigid admission refreshes the slot view at the exact color touch with AO enabled', async () => {
  for (const fresh of [true, false]) {
    const { admission, root, graph, events, restored } = fixture();
    assert.equal(await admission.prepareRigidBatch(root, {
      colorOnly: true,
      refreshColorView() { events.push(['refresh-view']); return fresh; },
    }), fresh);
    assert.deepEqual(events, [
      ['compile', graph.sceneTarget, root.material], ['refresh-view'],
      ...(fresh ? [['draw', graph.sceneTarget, root.material]] : []),
    ]);
    restored();
  }
});

test('rigid admission rejects mismatched or failed normal draws', async t => {
  for (const fault of ['wrong-target', 'wrong-override', 'plain-program', 'replace-target', 'resize-target',
    'lost-context', 'throw']) {
    await t.test(fault, async () => {
      const { admission, root, restored } = fixture({ fault });
      assert.equal(await admission.prepareRigidBatch(root), false);
      restored();
    });
  }
});

test('rigid admission restores the graph before polling and abandons a suspended candidate', async () => {
  const { admission, root, graph, events, batchProgram, renderer, restored } = fixture();
  let active = true;
  let pollNormal;
  const normalPending = new Promise(resolve => { pollNormal = resolve; });
  batchProgram.isReady = () => {
    if (events.at(-1)?.[2] !== graph.normalMaterial) return true;
    restored();
    assert.equal(renderer.__sfExactTargetTouch, undefined);
    pollNormal();
    return false;
  };
  const preparing = admission.prepareRigidBatch(root, { isActive: () => active });
  await normalPending;
  active = false;
  assert.equal(await preparing, false);
  assert.equal(events.filter(([step]) => step === 'draw').length, 1);
  restored();
});

test('a timed-out exact normal program leaves the hidden batch and graph state unmodified', async t => {
  const { admission, root, events, directProgram, restored } = fixture({ fault: 'pending-exact-program' });
  let now = 0;
  t.mock.method(performance, 'now', () => now);
  directProgram.isReady = () => {
    now = 20_001;
    return false;
  };
  assert.equal(await admission.prepareRigidBatch(root), false);
  assert.equal(events.filter(([step]) => step === 'draw').length, 1);
  restored();
});

test('the ordinary authored color observer still refuses an override pass', async () => {
  const { admission, scene, root, renderer, graph, restored } = fixture();
  scene.overrideMaterial = graph.normalMaterial;
  renderer.__sfGraphNormalPass = true;
  try {
    const receipt = await admission.touchSubjectExactTarget(root);
    assert.equal(receipt.nativeDrawObserved, false);
    assert.equal(receipt.incomplete, true);
    assert.equal(scene.overrideMaterial, graph.normalMaterial);
    assert.equal(renderer.__sfGraphNormalPass, true);
  } finally {
    scene.overrideMaterial = null;
    delete renderer.__sfGraphNormalPass;
  }
  restored();
});
