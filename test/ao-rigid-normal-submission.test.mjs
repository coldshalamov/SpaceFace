import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from '../vendor/three.module.js';

function createContext() {
  const listeners = new Map();
  const canvas = {
    width: 8, height: 8, style: {},
    addEventListener(type, callback) { listeners.set(type, callback); },
    removeEventListener(type) { listeners.delete(type); },
    setAttribute() {},
    emit(type, event) { listeners.get(type)?.(event); },
  };
  const constants = new Map();
  const names = new Map();
  const constant = (name) => {
    if (!constants.has(name)) {
      const value = 0x1000 + constants.size;
      constants.set(name, value);
      names.set(value, name);
    }
    return constants.get(name);
  };
  const matrixUniforms = [
    { name: 'modelViewMatrix', type: 0x8b5c, size: 1 },
    { name: 'normalMatrix', type: 0x8b5b, size: 1 },
    { name: 'modelMatrix', type: 0x8b5c, size: 1 },
  ];
  const matrices = {};
  const draws = [];
  let face;
  const matrix = (name, _transpose, values) => { matrices[name] = [...values]; };
  const context = new Proxy({
    canvas,
    drawingBufferWidth: 8,
    drawingBufferHeight: 8,
    getContextAttributes: () => ({ alpha: true, depth: true }),
    getExtension: () => null,
    getParameter(value) {
      switch (names.get(value)) {
        case 'VERSION': return 'WebGL 2.0 stub';
        case 'ALIASED_LINE_WIDTH_RANGE': return [1, 1];
        default: return 16;
      }
    },
    getShaderPrecisionFormat: () => ({ precision: 23, rangeMin: 127, rangeMax: 127 }),
    getProgramParameter(_program, value) {
      if (value === constant('ACTIVE_UNIFORMS')) return matrixUniforms.length;
      if (value === constant('ACTIVE_ATTRIBUTES')) return 0;
      return true;
    },
    getActiveUniform: (_program, index) => matrixUniforms[index],
    getUniformLocation: (_program, name) => name,
    getProgramInfoLog: () => '',
    getShaderInfoLog: () => '',
    getShaderParameter: () => true,
    isContextLost: () => false,
    frontFace(value) { face = names.get(value); },
    uniformMatrix3fv: matrix,
    uniformMatrix4fv: matrix,
    drawElements(...args) { draws.push({ args, face, ...matrices }); },
    drawElementsInstanced(...args) { draws.push({ args, face, ...matrices }); },
  }, {
    get(target, key) {
      if (key in target) return target[key];
      if (/^[A-Z0-9_]+$/.test(key)) return constant(key);
      if (key.startsWith('create')) return () => ({});
      return () => {};
    },
  });
  return { canvas, context, draws };
}

test('captured AO replay retains only consecutive ready rigid programs with identical GL draws', () => {
  function run(retain) {
    const { canvas, context, draws } = createContext();
    const renderer = new THREE.WebGLRenderer({ canvas, context });
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 100);
    camera.position.z = 5;
    const target = new THREE.WebGLRenderTarget(8, 8);
    const geometry = new THREE.BoxGeometry();
    const color = new THREE.MeshBasicMaterial();
    const normal = new THREE.MeshNormalMaterial({ blending: THREE.NoBlending });
    const meshes = Array.from({ length: 8 }, (_, i) => {
      const mesh = new THREE.Mesh(geometry, i === 1 ? Array(6).fill(color) : color);
      mesh.frustumCulled = false;
      mesh.position.set(i - 4, i, -i);
      mesh.scale.set(i % 2 ? -1 : 1, i + 1, 2);
      mesh.renderOrder = i;
      scene.add(mesh);
      return mesh;
    });
    const hooks = [];
    meshes[3].onAfterRender = () => hooks.push('after');
    let refuse = false;
    let rejected = 0;
    let admit = false;
    const direct = renderer.renderBufferDirect;
    renderer.renderBufferDirect = function (camera, scene, geometry, material, object, group) {
      const result = direct.call(this, camera, scene, geometry, material, object, group,
        admit ? (program) => {
          assert.ok(program.program);
          return !(refuse && material === normal && object === meshes[6]);
        } : undefined);
      if (result === false) rejected++;
      return result;
    };
    renderer.__sfRetainRigidNormalSubmission = retain;
    function frame({ reject = false, useNormalFlag = true, captureAvailable = true } = {}) {
      renderer.setRenderTarget(target);
      scene.overrideMaterial = null;
      renderer.__sfGraphNormalPass = false;
      const captured = renderer.renderAndCaptureList(scene, camera);
      draws.length = 0;
      hooks.length = 0;
      refuse = reject;
      scene.overrideMaterial = normal;
      renderer.__sfGraphNormalPass = useNormalFlag;
      const hits = renderer.renderCapturedList(scene, camera, captureAvailable ? captured : null);
      return { draws: [...draws], hooks: [...hooks], hits };
    }
    const first = frame();
    admit = true;
    const gated = frame({ reject: true });
    const colorFlag = frame({ useNormalFlag: false });
    canvas.emit('webglcontextlost', { preventDefault() {} });
    canvas.emit('webglcontextrestored');
    admit = false;
    const restored = frame();
    const missingCapture = frame({ captureAvailable: false });
    geometry.dispose();
    normal.dispose();
    color.dispose();
    target.dispose();
    return { first, gated, colorFlag, restored, missingCapture, rejected };
  }
  const baseline = run(false);
  const candidate = run(true);
  assert.equal(candidate.rejected, 1);
  assert.equal(candidate.first.draws.length, 13);
  assert.equal(candidate.gated.draws.length, 12);
  assert.deepEqual(new Set(candidate.first.draws.map(({ face }) => face)), new Set(['CCW', 'CW']));
  assert.deepEqual(candidate.first.hooks, ['after']);
  for (const [name, hits] of [['first', 10], ['gated', 8], ['colorFlag', 0], ['restored', 10], ['missingCapture', 0]]) {
    assert.equal(candidate[name].hits, hits, name);
    assert.deepEqual(candidate[name].draws, baseline[name].draws, name);
    assert.deepEqual(candidate[name].hooks, baseline[name].hooks, name);
  }
});

test('adjacent normal replay borrows color rows until an instanced entry empties', () => {
  function run({ stale = false, empty = false } = {}) {
    const { canvas, context, draws } = createContext();
    const renderer = new THREE.WebGLRenderer({ canvas, context });
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 100);
    camera.position.z = 5;
    const colorTarget = new THREE.WebGLRenderTarget(8, 8);
    const normalTarget = new THREE.WebGLRenderTarget(8, 8);
    const geometry = new THREE.BoxGeometry();
    const color = new THREE.MeshBasicMaterial();
    const normal = new THREE.MeshNormalMaterial();
    const pool = new THREE.InstancedMesh(geometry, color, 1);
    const rigid = [new THREE.Mesh(geometry, color), new THREE.Mesh(geometry, color)];
    const ordered = [rigid[0], pool, rigid[1]];
    const callbacks = [];
    let replayProof;
    let colorProof;
    let replaying = false;
    let checks = 0;

    for (const mesh of rigid) Object.defineProperty(mesh, 'isInstancedMesh', { get() {
      if (replaying) checks++;
      return false;
    } });
    ordered.forEach((mesh, index) => {
      mesh.frustumCulled = false;
      mesh.renderOrder = index;
      mesh.onBeforeRender = () => { if (replaying) callbacks.push(index); };
      scene.add(mesh);
    });
    scene.onBeforeRender = (_renderer, _scene, _camera, _target, capture) => {
      if (!replaying) { colorProof = capture; return; }
      replayProof = capture?.complete;
      if (empty) pool.count = 0;
    };
    scene.onBeforeRender.spacefaceDynamicBufferHook = true;

    renderer.setRenderTarget(colorTarget);
    renderer.render(scene, camera); // First-link frames cannot publish a reusable color receipt.
    draws.length = 0;
    const captured = renderer.renderAndCaptureList(scene, camera);
    assert.equal(draws.length, 3, 'the three color draws submitted');
    assert.ok(colorProof, 'the color pass began with an eligible receipt');
    assert.equal(colorProof.complete, true, 'the color pass completed its receipt');
    if (stale) renderer.render(new THREE.Scene(), camera);
    draws.length = 0;
    renderer.setRenderTarget(normalTarget);
    scene.overrideMaterial = normal;
    replaying = true;
    renderer.renderCapturedList(scene, camera, captured);
    renderer.dispose();
    return { draws, callbacks, checks, replayProof };
  }

  const fresh = run();
  const stale = run({ stale: true });
  assert.equal(fresh.replayProof, true, 'the scene hook receives the complete color receipt');
  assert.equal(stale.replayProof, undefined);
  assert.deepEqual(fresh.draws, stale.draws);
  assert.deepEqual(fresh.callbacks, [0, 1, 2]);
  assert.deepEqual(stale.callbacks, fresh.callbacks);
  assert.equal(stale.checks - fresh.checks, 2, 'replay skips the two rigid rows in its instance-count scan');
  const empty = run({ empty: true });
  assert.deepEqual(empty.callbacks, [0, 2]);
  assert.equal(empty.draws.length, 2);
});
