import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from '../vendor/three.module.js';
import { Mesh as GameMesh, MeshStandardMaterial } from 'three';
import { createUnreadyDrawableGuard, installFlightGpuCounters, fallBackFromFailedProgram } from '../src/render/pipelineReadiness.js';
import { flightProgramFactory, useStockProgram } from '../src/render/programTable.js';
import { releaseStaticBatchGeometryForObject } from '../src/render/staticBatchGeometryCache.js';
import { beginOpeningFirstDrawObservation } from '../src/render/residencyManager.js';
import { bindAuthoredPartsRuntime, poolStaticPropLeaves, syncAuthoredInstancePools, unpoolStaticPropLeaves } from '../src/render/partsLibrary.js';
import { installIllustratedSurface } from '../src/render/illustratedSurface.js';
import { canonicalizeAuthoredProgramState } from '../src/render/programCanon.js';
import { markPlowRim } from '../src/render/forceLanguage/plowRim.js';
import { ContrailTrail } from '../src/render/thruster/ribbon/contrailTrail.js';
import {
  admitStaticProjectionGroup, invalidateStaticProjectionGroup, freezeStaticChildMatrices,
} from '../src/render/staticChildMatrices.js';

const flightBlocks = { SfFlightMaterial: 0, SfFlightFrame: 1, SfFlightLights: 2 };

function createContext(uniforms = [{ name: 'map', type: 0x8b5e, size: 1 }]) {
  const listeners = new Map();
  const canvas = {
    width: 8, height: 8, style: {},
    addEventListener(type, callback) { listeners.set(type, callback); },
    removeEventListener(type) { listeners.delete(type); },
    emit(type, event) { listeners.get(type)?.(event); },
    setAttribute() {},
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
  const draws = [];
  const context = new Proxy({
    canvas,
    drawingBufferWidth: 8,
    drawingBufferHeight: 8,
    getContextAttributes: () => ({ alpha: true, depth: true }),
    getExtension: () => null,
    getParameter(value) {
      switch (names.get(value)) {
        case 'VERSION': return 'WebGL 2.0 stub';
        case 'UNPACK_ROW_LENGTH':
        case 'UNPACK_SKIP_PIXELS':
        case 'UNPACK_SKIP_ROWS': return 0;
        case 'ALIASED_LINE_WIDTH_RANGE': return [1, 1];
        default: return 16;
      }
    },
    getShaderPrecisionFormat: () => ({ precision: 23, rangeMin: 127, rangeMax: 127 }),
    getProgramParameter(_program, value) {
      if (value === constant('ACTIVE_UNIFORMS')) return uniforms.length;
      if (value === constant('ACTIVE_ATTRIBUTES')) return 1;
      return true;
    },
    getActiveUniform: (_program, index) => uniforms[index],
    getActiveAttrib: () => ({ name: 'position', type: 0x8b51, size: 1 }),
    getAttribLocation: () => 0,
    getUniformLocation: (_program, name) => name,
    getUniformBlockIndex: (_program, name) => flightBlocks[name] ?? 0xffffffff,
    getProgramInfoLog: () => '',
    getShaderInfoLog: () => '',
    getShaderParameter: () => true,
    isContextLost: () => false,
    drawElements(...args) { draws.push(args); },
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

test('admission pins the native compiled program once across material retirement and releases it on teardown', () => {
  const { canvas, context } = createContext();
  const renderer = new THREE.WebGLRenderer({ canvas, context, idleProgramLimit: 0 });
  renderer.spacefaceProgramFactory = flightProgramFactory;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera();
  const geometry = new THREE.PlaneGeometry();
  const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial());
  scene.add(mesh);
  const links = [];
  context.linkProgram = handle => links.push(handle);
  function admit() {
    canonicalizeAuthoredProgramState(scene, { retainPrograms: true });
    const selected = new Set();
    renderer.compile(scene, camera, scene, selected);
    assert.equal(scene.children.length, 1);
    assert.equal(selected.size, 1);
    return [...selected][0];
  }
  const program = admit();
  mesh.material.dispose();
  assert.equal(program.usedTimes, 1, 'a single cache reference keeps the program alive');
  mesh.material = new THREE.MeshBasicMaterial({ color: 0x246aff });
  assert.equal(admit() === program, true);
  mesh.material.dispose();
  assert.equal(links.length, 1, 'no new link and no proxy material variant');
  assert.equal(program.usedTimes, 1, 'no additional pin on a repeated admission');
  geometry.dispose();
  renderer.dispose();
  assert.equal(program.usedTimes, 0);
});

test('adjacent crowd palette rows upload in one rectangle, with sparse float offsets and byte fallback', () => {
  const { canvas, context } = createContext();
  const renderer = new THREE.WebGLRenderer({ canvas, context });
  const writes = [], skips = [], queries = [];
  const get = context.getParameter;
  context.getParameter = key => {
    if ([context.UNPACK_ROW_LENGTH, context.UNPACK_SKIP_PIXELS, context.UNPACK_SKIP_ROWS].includes(key)) queries.push(key);
    return get(key);
  };
  context.texSubImage2D = (...args) => writes.push([...args.slice(2, 6), args[9]]);
  context.pixelStorei = (key, value) => {
    if (key === context.UNPACK_SKIP_PIXELS || key === context.UNPACK_SKIP_ROWS) skips.push(value);
  };
  function submit(texture) {
    texture.needsUpdate = true;
    renderer.initTexture(texture);
  }
  const palette = new THREE.DataTexture(new Float32Array(8 * 8 * 4), 8, 8, THREE.RGBAFormat, THREE.FloatType);
  submit(palette);
  writes.length = 0;
  palette.addUpdateRange(32 * 6 + 8, 12);
  palette.addUpdateRange(32, 32);
  palette.addUpdateRange(64, 16);
  palette.addUpdateRange(80, 16);
  palette.addUpdateRange(96, 32);
  submit(palette);
  assert.deepEqual(writes, [[0, 1, 8, 3, 32], [2, 6, 3, 1, 200]]);
  assert.deepEqual(palette.updateRanges, []);
  renderer.resetState();
  writes.length = skips.length = 0;
  palette.addUpdateRange(4, 4);
  palette.addUpdateRange(100, 4);
  submit(palette);
  assert.deepEqual(writes, [[1, 0, 1, 1, 4], [1, 3, 1, 1, 100]]);
  assert.deepEqual(skips, [], 'typed offsets avoid per-row driver state changes');
  const bytes = new THREE.DataTexture(new Uint8Array(8 * 8 * 4), 8, 8);
  submit(bytes);
  writes.length = 0;
  bytes.addUpdateRange(76, 8);
  submit(bytes);
  assert.deepEqual(writes, [[3, 2, 2, 1, undefined]]);
  assert.deepEqual(skips, [3, 2, 0, 0]);
  assert.deepEqual(queries, [], 'no synchronous unpack reads on the first upload or after a state reset');
  palette.dispose();
  bytes.dispose();
  renderer.dispose();
});

test('after the first observation, only the unlinked variant misses the draw, including a lazy nested mount', async () => {
  const { canvas, context, draws } = createContext();
  const completion = 0x91b1;
  context.getExtension = name => name === 'KHR_parallel_shader_compile' ? { COMPLETION_STATUS_KHR: completion } : null;
  const query = context.getProgramParameter;
  let pending = false, polls = 0;
  context.getProgramParameter = (program, key) => {
    if (key === completion) { polls++; return !pending; }
    if (pending) assert.fail('introspection would block this draw');
    return query(program, key);
  };
  const renderer = new THREE.WebGLRenderer({ canvas, context });
  const misses = [];
  renderer.spacefaceProgramFactory = {
    ...flightProgramFactory,
    bind(p, existing, sourceKey) {
      const result = flightProgramFactory.bind(p, existing, sourceKey);
      if (!existing && p.flightProgramMiss) misses.push(p.flightProgramMiss);
      return result;
    },
  };
  const render = { drawMisses: { lateCompile: 0 } };
  let revealed = false;
  installFlightGpuCounters(renderer, render, () => revealed);
  const raw = renderer.renderBufferDirect;
  const guard = createUnreadyDrawableGuard(renderer, { disarmOnSettle: true, isRevealed: () => revealed });
  const camera = new THREE.PerspectiveCamera();
  camera.position.z = 5;
  const scene = new THREE.Scene(), root = new THREE.Group();
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(), new THREE.MeshBasicMaterial());
  root.add(mesh);
  scene.add(root);
  const observation = beginOpeningFirstDrawObservation(renderer, { submissionScene: scene });
  renderer.render(scene, camera);
  observation.finish();
  revealed = true;
  const effect = new THREE.Mesh(mesh.geometry, new THREE.ShaderMaterial());
  root.add(effect, effect.clone());
  pending = true;
  const frame = () => {
    guard.hide(scene);
    try {
      assert.equal(renderer.renderBufferDirect, raw);
      renderer.render(scene, camera);
    } finally { guard.restore(); }
  };
  frame();
  assert.equal(draws.length, 2, 'the warm hull drew in both frames');
  assert.equal(polls, 0, 'no completion poll inside the submitting frame');
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(polls, 1, 'both new draws share one outstanding link');
  assert.equal(render.flightGpu.programLinks, 1);
  assert.equal(render.drawMisses.lateCompile, 1);
  const effectKey = THREE.spacefaceProgramSourceKey(effect.material.vertexShader, effect.material.fragmentShader, false)
    + JSON.stringify(Object.entries(effect.material.defines || {}).sort());
  assert.ok(misses.some(miss => miss.kind === 'effect' && miss.shaderType === 'ShaderMaterial'
    && miss.key === effectKey && miss.vertexShader === effect.material.vertexShader
    && miss.fragmentShader === effect.material.fragmentShader),
  'the revealed link is attributed to its exact missing recipe');
  assert.equal(renderer.renderLists.get(scene, 0).refused.has(effect), true);
  pending = false;
  await new Promise(resolve => setTimeout(resolve, 40));
  frame();
  assert.equal(draws.length, 5);
  assert.equal(renderer.renderLists.get(scene, 0).refused.size, 0);
  const count = polls;
  frame();
  assert.equal(polls, count, 'no link polling after reflection');
  const late = renderer.properties.get(effect.material).currentProgram;
  const deleted = [];
  context.deleteProgram = handle => deleted.push(handle);
  const handle = late.program;
  const warn = console.warn;
  try {
    console.warn = () => {};
    fallBackFromFailedProgram(renderer, late, [root], new Error('exact shader program link timed out'));
  } finally { console.warn = warn; }
  assert.deepEqual(deleted, [handle]);
  assert.ok(!renderer.info.programs.includes(late));
  renderer.dispose();
});

test('a compact batch sends its real draw ids and matrices once per changed binding', () => {
  const { canvas, context } = createContext();
  const inputs = [
    { name: 'sfBatchIds[0]', type: 0x1405, size: 16 },
    { name: 'sfBatchPose[0]', type: 0x8b5c, size: 16 },
  ];
  const get = context.getProgramParameter;
  context.getProgramParameter = (program, key) => key === context.ACTIVE_UNIFORMS ? inputs.length : get(program, key);
  context.getActiveUniform = (program, i) => inputs[i];
  const poses = [], ids = [];
  context.uniform1uiv = (_, v) => ids.push(v.slice());
  context.uniformMatrix4fv = (_, transpose, v) => poses.push(v.slice());
  const renderer = new THREE.WebGLRenderer({ canvas, context });
  const camera = new THREE.PerspectiveCamera();
  camera.position.z = 5;
  const scene = new THREE.Scene();
  const batch = new THREE.BatchedMesh(2, 4, 6, new THREE.MeshBasicMaterial());
  batch.frustumCulled = batch.perObjectFrustumCulled = batch.sortObjects = false;
  const id = batch.addGeometry(new THREE.PlaneGeometry());
  batch.setVisibleAt(batch.addInstance(id), false);
  const shown = batch.addInstance(id);
  scene.add(batch);
  renderer.render(scene, camera);
  renderer.render(scene, camera);
  batch.setMatrixAt(shown, new THREE.Matrix4().makeTranslation(7, 0, 0));
  renderer.render(scene, camera);
  assert.equal(ids.length, 1);
  assert.equal(ids[0][0], shown);
  assert.equal(poses.length, 2);
  assert.equal(poses[1][16 * shown + 12], 7);
  batch.dispose();
  renderer.dispose();
});

test('a grown flight batch uploads the drawn prefix and keeps sparse high IDs on textures', () => {
  const { canvas, context, draws } = createContext([
    { name: 'sfBatchIds[0]', type: 0x1405, size: 16 },
    { name: 'sfBatchPose[0]', type: 0x8b5c, size: 16 },
    { name: 'sfBatchInline', type: 0x8b56, size: 1 },
  ]);
  const inline = [], poses = [], ids = [];
  context.uniform1i = (loc, value) => { if (loc === 'sfBatchInline') inline.push(!!value); };
  context.uniform1uiv = (_, data, start, length) => ids.push([...data.slice(start, start + length)]);
  context.uniformMatrix4fv = (_, transpose, data, start, length) => poses.push(data.slice(start, start + length));
  const renderer = new THREE.WebGLRenderer({ canvas, context });
  const camera = new THREE.PerspectiveCamera();
  const scene = new THREE.Scene();
  const batch = new THREE.BatchedMesh(32, 4, 6, new THREE.MeshBasicMaterial());
  batch.frustumCulled = batch.perObjectFrustumCulled = batch.sortObjects = false;
  batch._sfBatchBounds = [];
  const id = batch.addGeometry(new THREE.PlaneGeometry());
  for (let i = 0; i < 32; i++) batch.setVisibleAt(batch.addInstance(id), i === 0);
  batch.setMatrixAt(7, new THREE.Matrix4().makeTranslation(14, 0, 0));
  scene.add(batch);
  const frame = () => renderer.render(scene, camera);
  frame();
  assert.equal(inline.at(-1), false, 'warm the full texture route before revealing the scene');
  renderer.__sfRawFlightScene = scene;
  frame();
  frame();
  assert.equal(inline.at(-1), true);
  assert.deepEqual(ids, [[0]]);
  assert.deepEqual(poses.map(a => a.length), [16]);
  batch.setVisibleAt(7, true);
  frame();
  assert.deepEqual(ids.at(-1), [0, 7]);
  assert.equal(poses[1].length, 8 * 16);
  assert.equal(poses[1][7 * 16 + 12], 14, 'reveal a matrix without a pose version change');
  batch.setVisibleAt(0, false);
  batch.setVisibleAt(7, false);
  batch.setVisibleAt(28, true);
  frame();
  assert.equal(inline.at(-1), false, 'one high ID cannot be remapped into a lower material slot');
  assert.equal(batch._indirectTexture.image.data[0], 28);
  batch.setVisibleAt(28, false);
  frame();
  assert.equal(draws.length, 6);
  batch.deleteInstance(7);
  assert.equal(batch.addInstance(id), 7);
  frame();
  assert.deepEqual(ids.at(-1), [7]);
  assert.equal(poses.at(-1)[7 * 16 + 12], 0, 'reusing a seat uploads its replacement matrix');
  assert.equal(draws.length, 7);
  batch.dispose();
  renderer.dispose();
});

test('a geometry admission uploads two shared stores and preserves each draw and edit offset', () => {
  const { canvas, context, draws } = createContext();
  context.STATIC_DRAW = THREE.StaticDrawUsage;
  const uploads = [], offsets = [], updates = [], releases = [];
  context.bufferData = (target, data) => uploads.push([target, data.byteLength]);
  context.vertexAttribPointer = (...args) => offsets.push(args[5]);
  context.bufferSubData = (target, offset) => updates.push([target, offset]);
  context.deleteBuffer = buffer => releases.push(buffer);
  const renderer = new THREE.WebGLRenderer({ canvas, context });
  const camera = new THREE.PerspectiveCamera();
  camera.position.z = 5;
  const scene = new THREE.Scene();
  const a = new THREE.PlaneGeometry(), b = new THREE.PlaneGeometry();
  const material = new THREE.MeshBasicMaterial();
  const first = new THREE.Mesh(a, material);
  scene.add(first, new THREE.Mesh(b, material));
  renderer.initGeometryBuffers([a, b], []);
  renderer.initGeometryBuffers([a, b], []);
  assert.deepEqual(uploads, [[context.ARRAY_BUFFER, 256], [context.ELEMENT_ARRAY_BUFFER, 24]]);
  renderer.render(scene, camera);
  assert.deepEqual(draws.map(row => row[3]), [0, 12]);
  assert.ok(offsets.includes(128));
  scene.remove(first);
  a.dispose();
  assert.equal(releases.length, 0);
  b.attributes.position.addUpdateRange(3, 3);
  b.attributes.position.needsUpdate = true;
  renderer.render(scene, camera);
  assert.deepEqual(updates, [[context.ARRAY_BUFFER, 140]]);
  assert.equal(draws.at(-1)[3], 12);
  b.dispose();
  assert.equal(releases.length, 2);
  const left = new THREE.InstancedMesh(new THREE.PlaneGeometry(), material, 1);
  const right = new THREE.InstancedMesh(left.geometry, material, 1);
  renderer.initGeometryBuffers([], [{ object: left }, { object: right }]);
  assert.deepEqual(uploads.at(-1), [context.ARRAY_BUFFER, 128]);
  left.dispose();
  assert.equal(releases.length, 2);
  right.instanceMatrix.needsUpdate = true;
  renderer.initGeometryBuffers([], [{ object: right }]);
  assert.deepEqual(updates.at(-1), [context.ARRAY_BUFFER, 64]);
  right.dispose();
  assert.equal(releases.length, 3);
  renderer.dispose();
});

test('folded hulls share aligned ranges without uploading static state again and keep live paint', () => {
  const { canvas, context } = createContext();
  const writes = [], binds = [], releases = [];
  context.bindBufferRange = (target, point, buffer, offset, size) => binds.push({ buffer, offset, size });
  context.bufferSubData = (target, offset, data) => {
    if (target === context.UNIFORM_BUFFER && data.length === 64) writes.push(data.slice());
  };
  context.deleteBuffer = buffer => releases.push(buffer);
  const renderer = new THREE.WebGLRenderer({ canvas, context });
  renderer.spacefaceProgramFactory = flightProgramFactory;
  const camera = new THREE.PerspectiveCamera();
  camera.position.z = 5;
  const scene = new THREE.Scene();
  const geometry = new THREE.PlaneGeometry();
  const a = new THREE.MeshStandardMaterial({ color: 0xff0000 });
  const b = new THREE.MeshStandardMaterial({ color: 0x0000ff });
  scene.add(new THREE.Mesh(geometry, a), new THREE.Mesh(geometry, b));
  renderer.render(scene, camera);
  renderer.render(scene, camera);
  assert.equal(writes.length, 2);
  assert.deepEqual([...writes[0].slice(52, 56)], [1, 0, 0, 1]);
  assert.deepEqual([...writes[1].slice(52, 56)], [0, 0, 1, 1]);
  assert.equal(binds.length, 4);
  assert.equal(binds[0].buffer, binds[1].buffer);
  assert.equal(binds[0].offset, 0);
  assert.equal(binds[1].offset, 256);
  assert.deepEqual(binds.slice(2), binds.slice(0, 2));
  b.color.setHex(0x00ff00);
  b.opacity = 0.5;
  renderer.render(scene, camera);
  assert.equal(writes.length, 3);
  assert.deepEqual([...writes[2].slice(52, 56)], [0, 1, 0, 0.5]);
  a.dispose();
  assert.ok(!releases.includes(binds[0].buffer));
  b.dispose();
  assert.ok(releases.includes(binds[1].buffer));
  renderer.dispose();
});

test('folded paint writes its block once and keeps live UV controls, texture swaps and hooks', () => {
  const { canvas, context } = createContext();
  const renderer = new THREE.WebGLRenderer({ canvas, context });
  renderer.spacefaceProgramFactory = flightProgramFactory;
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera();
  camera.position.z = 5;
  const map = new THREE.Texture(), geometry = new THREE.PlaneGeometry();
  const material = new THREE.MeshStandardMaterial({ map });
  scene.add(new THREE.Mesh(geometry, material));
  const draw = () => renderer.render(scene, camera);
  draw();
  const { uniforms, sfMaterialBlock } = renderer.properties.get(material);
  assert.ok(sfMaterialBlock);
  const copies = [];
  for (const key of ['diffuse', 'emissive', 'mapTransform']) {
    const value = uniforms[key].value, copy = value.copy;
    value.copy = function (source) { copies.push(key); return copy.call(this, source); };
  }
  material.color.setRGB(1, 0, 0);
  material.opacity = .5;
  material.emissive.setRGB(0, 1, 0);
  material.emissiveIntensity = .25;
  material.roughness = .75;
  material.metalness = .5;
  draw();
  assert.deepEqual([...sfMaterialBlock.data.slice(52, 61)], [1, 0, 0, .5, 0, .25, 0, .75, .5]);
  assert.deepEqual(copies, [], 'no classic paint or default transform copy');

  const uv = uniforms.mapTransform.value;
  map.offset.x = .25;
  draw();
  assert.equal(uv.elements[6], .25);
  map.matrixAutoUpdate = false;
  map.matrix.makeTranslation(.5, .75);
  draw();
  assert.ok(uv.equals(map.matrix));
  const version = material.version;
  const replacement = material.map = new THREE.Texture();
  draw();
  assert.equal(material.version, version);
  assert.equal(uniforms.map.value, replacement);
  assert.ok(uv.equals(new THREE.Matrix3()), 'a default map clears the previous manual transform');
  replacement.updateMatrix = function () { this.matrix.makeTranslation(.125, .5); };
  draw();
  assert.equal(uv.elements[6], .125);

  const neutral = new THREE.DataTexture();
  neutral.isSpacefaceNeutralMap = true;
  material.map = neutral;
  draw();
  assert.ok(uv.equals(new THREE.Matrix3()), 'an empty slot clears the last custom UV transform');
  const priorCount = copies.length;
  draw();
  assert.equal(copies.length, priorCount, 'the immutable neutral binding needs no repeated matrix copy');
  material.map = replacement;
  draw();
  assert.equal(uv.elements[6], .125, 'streamed detail can replace a blank without a material version bump');
  neutral.dispose();

  material.onBeforeRender = () => material.color.setRGB(0, 0, 1);
  draw();
  assert.ok(uniforms.diffuse.value.equals(material.color), 'custom hooks retain classic values');
  assert.ok(copies.includes('emissive'));
  material.dispose();
  geometry.dispose();
  map.dispose();
  replacement.dispose();
  renderer.dispose();
});

test('opening variants compile each shared stage once per context and still link each distinct pair', () => {
  const { canvas, context } = createContext();
  const compiled = [], deleted = [];
  context.createShader = type => ({ type });
  context.compileShader = shader => compiled.push(shader);
  context.deleteShader = shader => deleted.push(shader);
  const renderer = new THREE.WebGLRenderer({ canvas, context });
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera();
  const geometry = new THREE.PlaneGeometry();
  function variant(x, y) {
    const material = new THREE.ShaderMaterial({
      vertexShader: `void main(){gl_Position=vec4(position+${x}.0,1.0);}`,
      fragmentShader: `void main(){gl_FragColor=vec4(${y}.0,0.,0.,1.);}`,
    });
    const mesh = new THREE.Mesh(geometry, material);
    scene.add(mesh);
    renderer.compile(mesh, camera, scene);
    return renderer.properties.get(material).currentProgram;
  }
  const a = variant(0, 0), b = variant(0, 1), c = variant(1, 1);
  assert.equal(compiled.length, 4);
  assert.equal(a.vertexShader, b.vertexShader);
  assert.equal(b.fragmentShader, c.fragmentShader);
  assert.equal(renderer.info.programs.length, 3);
  for (let i = 2; i <= 64; i++) variant(0, i);
  assert.equal(deleted.length, 1, 'the oldest fragment retires under pressure');
  assert.equal(deleted[0], a.fragmentShader);
  assert.equal(variant(0, 65).vertexShader, a.vertexShader);
  canvas.emit('webglcontextlost', { preventDefault() {} });
  canvas.emit('webglcontextrestored');
  const fresh = variant(0, 1);
  assert.notEqual(fresh.vertexShader, b.vertexShader);
  assert.notEqual(fresh.fragmentShader, b.fragmentShader);
  const before = deleted.length;
  renderer.dispose();
  assert.equal(deleted.length, before + 2, 'dispose releases the new context only');
  geometry.dispose();
});

test('dead shared wrapper converges on one offscreen program', () => {
  const { canvas, context, draws } = createContext();
  const renderer = new THREE.WebGLRenderer({ canvas, context, idleProgramLimit: 8 });
  const scene = new THREE.Scene();
  const idleScene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 30);
  camera.position.z = 5;
  const geometry = new THREE.PlaneGeometry();
  const first = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial());
  const second = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial());
  second.material.customProgramCacheKey = () => 'second key for identical source';
  scene.add(first, second);
  const parked = new THREE.Mesh(geometry, new THREE.MeshNormalMaterial());
  const parkedAlias = new THREE.Mesh(geometry, new THREE.MeshNormalMaterial());
  parkedAlias.material.customProgramCacheKey = () => 'idle key alias';
  idleScene.add(parked, parkedAlias);
  const current = (mesh) => renderer.properties.get(mesh.material).currentProgram;
  const requests = [];
  renderer.userData = { spacefaceQueuePipelineAdmission(mesh) { requests.push(mesh); } };
  const guard = createUnreadyDrawableGuard(renderer);
  const nativeCreateProgram = context.createProgram;
  let links = 0;
  context.createProgram = () => { links++; return nativeCreateProgram(); };
  let deadHandle;
  for (const key of ['getProgramParameter', 'getProgramInfoLog', 'getActiveUniform', 'getActiveAttrib',
    'getUniformLocation', 'getAttribLocation', 'useProgram', 'deleteProgram']) {
    const call = context[key];
    context[key] = (program, ...args) => {
      if (deadHandle) assert.notEqual(program, deadHandle, `must avoid ${key} on the dead handle`);
      return call(program, ...args);
    };
  }
  try {
    renderer.render(idleScene, camera);
    const idle = current(parked);
    assert.equal(current(parkedAlias), idle);
    parked.material.dispose();
    parkedAlias.material.dispose();
    renderer.compile(scene, camera);
    const stale = current(first);
    assert.equal(current(second), stale);
    assert.notEqual(stale, idle);
    assert.equal(links, 2);
    deadHandle = stale.program;
    stale.program = undefined;
    draws.length = 0;

    guard.hide(scene);
    try { renderer.render(scene, camera); } finally { guard.restore(); }
    assert.deepEqual(draws, [], 'the presented pass never submits a stale program');
    assert.equal(links, 2, 'the presented pass does not recompile');
    assert.deepEqual(requests, [first, second]);
    assert.deepEqual(renderer.info.programs, [], 'the dead wrapper left the active cache');

    renderer.compile(scene, camera);
    const fresh = current(first);
    assert.notEqual(fresh, stale);
    assert.equal(current(second), fresh, 'both exact keys share one replacement by shader source');
    assert.equal(links, 3);
    guard.hide(scene);
    try { renderer.render(scene, camera); } finally { guard.restore(); }
    assert.equal(draws.length, 2, 'both meshes draw the replacement program');

    renderer.compile(idleScene, camera);
    assert.equal(current(parked), idle);
    assert.equal(current(parkedAlias), idle, 'an unrelated idle alias survives retirement');
    assert.equal(links, 3);
  } finally {
    first.material.dispose(); second.material.dispose();
    parked.material.dispose(); parkedAlias.material.dispose();
    geometry.dispose();
  }
});

test('a rigid assembly uses one bound and one draw, retaining live visibility and a moved root', () => {
  const { canvas, context, draws } = createContext();
  const counts = [];
  context.drawElementsInstanced = (...args) => counts.push(args.at(-1));
  const renderer = new THREE.WebGLRenderer({ canvas, context });
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera();
  camera.position.z = 5;
  const assembly = new THREE.Group();
  const geometry = new THREE.PlaneGeometry(0.2, 0.2);
  const material = new THREE.MeshBasicMaterial();
  for (let i = 0; i < 4; i++) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.x = i / 4;
    assembly.add(mesh);
  }
  scene.add(assembly);
  freezeStaticChildMatrices(assembly);
  const guard = createUnreadyDrawableGuard(renderer, { isRevealed: () => true, disarmOnSettle: true });
  const draw = () => {
    guard.hide(scene);
    try { renderer.render(scene, camera); } finally { guard.restore(); }
  };
  const leaf = assembly.children[2];
  assert.equal(leaf.matrixWorldAutoUpdate, false);
  draw();
  assert.deepEqual(counts, [4]);
  assert.equal(draws.length, 0);
  assembly.position.x = 90;
  draw();
  assert.deepEqual(counts, [4], 'the whole assembly is outside the frustum');
  assert.equal(leaf.getWorldPosition(new THREE.Vector3()).x, 90.5);
  assembly.position.x = 0;
  leaf.visible = false;
  draw();
  assert.equal(draws.length, 3);
  leaf.visible = true;
  leaf.isMesh = false;
  draw();
  assert.deepEqual(counts, [4], 'a part handed to another draw owner cannot stay in the rigid batch');
  assert.equal(draws.length, 6, 'only the three direct siblings remain');
  leaf.isMesh = true;
  draw();
  assert.deepEqual(counts, [4, 4], 'handback restores the complete batch');
  leaf.position.x = 100;
  leaf.updateMatrix();
  draw();
  assert.equal(draws.length, 9, 'editing a plate retires the stale aggregate and copy matrices');
  const hull = new THREE.Group();
  hull.add(assembly);
  scene.add(hull);
  freezeStaticChildMatrices(hull);
  let disposed = 0;
  assembly.sfRigidGroup.batch.addEventListener('dispose', () => disposed++);
  scene.remove(hull);
  hull.traverse(releaseStaticBatchGeometryForObject);
  assert.equal(disposed, 1, 'a nested batch retires with the hull, before its shared geometry');
  assert.equal(assembly.sfRigidGroup, null);
  renderer.dispose();
});

test('DriveHistory uploads only adjacent new samples and recovers after missed draws', t => {
  const { canvas, context } = createContext([]);
  const trail = new ContrailTrail(THREE, { samples: 8 });
  const history = trail._history.sfPackedData;
  const gpu = new Float32Array(history.length);
  const writes = [];
  context.getUniformBlockIndex = (_, name) => name === 'DriveHistory' ? 0 : 0xffffffff;
  context.bufferSubData = (target, offset, data, start = 0, count = data.length) => {
    if (target !== context.UNIFORM_BUFFER || data !== history) return;
    gpu.set(data.subarray(start, start + count), offset / 4);
    writes.push(count * 4);
  };
  const renderer = new THREE.WebGLRenderer({ canvas, context });
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera();
  trail.attach(scene);
  t.after(() => { trail.dispose(); renderer.dispose(); });
  let x = 0;
  const append = count => {
    for (let i = 0; i < count; i++) trail._push(++x, 1, 2, 0.5, 0, 1, 1);
    trail._publish();
  };
  function draw(...bytes) {
    renderer.render(scene, camera);
    assert.deepEqual(writes.splice(0), bytes);
    assert.deepEqual(gpu, history);
  }
  append(2);
  draw(history.byteLength);
  append(1);
  draw(32);
  draw();
  append(2);
  draw(64);
  append(1);
  append(1);
  draw(history.byteLength);
  // Free the oldest samples to cross the physical start of the ring.
  trail._live -= 2;
  append(2);
  draw(32, 32);
});

test('illustrated paints reuse numeric pass data until a private hook or a new picture intervenes', t => {
  const { canvas, context } = createContext([
    { name: 'sfNocturneProbeCenter[0]', type: 0x8b51, size: 4 },
    { name: 'sfPlowRim', type: 0x1406, size: 1 },
  ]);
  const renderer = new THREE.WebGLRenderer({ canvas, context });
  t.after(() => renderer.dispose());
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera();
  camera.position.z = 5;
  const geometry = new THREE.PlaneGeometry();
  const bodies = [0, 1, 2].map(i => {
    const paint = new MeshStandardMaterial();
    installIllustratedSurface(paint);
    const mesh = new THREE.Mesh(geometry, paint);
    mesh.renderOrder = i;
    mesh.userData.powerPlowRim = i / 4;
    scene.add(mesh);
    return mesh;
  });
  let probes = 0;
  const rims = [];
  context.uniform3fv = name => { if (name === 'sfNocturneProbeCenter[0]') probes++; };
  context.uniform1f = (name, value) => { if (name === 'sfPlowRim') rims.push(value); };
  renderer.render(scene, camera);
  assert.equal(probes, 1);
  assert.deepEqual(rims, [0, 0.25, 0.5]);
  renderer.render(scene, camera);
  assert.equal(probes, 2, 'each pass resubmits the current camera data');
  bodies[1].material.onBeforeRender = () => {};
  renderer.render(scene, camera);
  assert.equal(probes, 5, 'a private intervening draw restores both complete bindings');
});

test('flight probes skip identical packed uploads, retaining live edits, private overrides and context restore', t => {
  const { canvas, context } = createContext([
    { name: 'sfNocturneProbeCenter[0]', type: 0x8b51, size: 4 },
    { name: 'sfNocturneProbeParams[0]', type: 0x8b52, size: 4 },
  ]);
  const renderer = new THREE.WebGLRenderer({ canvas, context });
  t.after(() => renderer.dispose());
  renderer.spacefaceProgramFactory = flightProgramFactory;
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera();
  camera.position.z = 5;
  const centers = new Float32Array(12), params = new Float32Array(16);
  const geometry = new THREE.PlaneGeometry();
  for (let i = 0; i < 3; i++) {
    const paint = new THREE.MeshStandardMaterial();
    paint.onBeforeCompile = shader => {
      shader.uniforms.sfNocturneProbeCenter = { value: centers };
      shader.uniforms.sfNocturneProbeParams = { value: params };
    };
    const mesh = new THREE.Mesh(geometry, paint);
    mesh.renderOrder = i;
    scene.add(mesh);
  }
  const locations = [], gains = [];
  context.uniform3fv = (_, data) => locations.push(data.at(-1));
  context.uniform4fv = (_, data) => gains.push(data.at(-1));
  renderer.render(scene, camera);
  centers[11] = 5;
  params[15] = -0;
  renderer.render(scene, camera);
  assert.deepEqual(locations, [0, 5]);
  assert.deepEqual(gains, [0, -0]);
  const privateSlot = renderer.properties.get(scene.children[1].material).uniforms.sfNocturneProbeCenter;
  privateSlot.value = Array.from({ length: 4 }, () => new THREE.Vector3(0, 0, 9));
  renderer.render(scene, camera);
  assert.deepEqual(locations, [0, 5, 9, 5]);
  privateSlot.value = centers.slice();
  renderer.render(scene, camera);
  assert.equal(locations.length, 4);
  privateSlot.value = new Float32Array([1, 2, 3]);
  renderer.render(scene, camera);
  assert.deepEqual(locations, [0, 5, 9, 5, 3, 5]);
  canvas.emit('webglcontextlost', { preventDefault() {} });
  canvas.emit('webglcontextrestored');
  renderer.render(scene, camera);
  assert.deepEqual(locations, [0, 5, 9, 5, 3, 5, 5]);
  assert.deepEqual(gains, [0, -0, -0]);
});

test('ships that share one paint each draw with their own lit edge, plates drawn as one included', () => {
  const { canvas, context } = createContext([
    { name: 'sfPlowRim', type: 0x1406, size: 1 },
    { name: 'sfFrost', type: 0x1406, size: 1 },
  ]);
  let sent = 0, frost = 0;
  const drawn = [], ice = [];
  context.uniform1f = (location, value) => {
    if (location === 'sfPlowRim') sent = value;
    if (location === 'sfFrost') frost = value;
  };
  context.drawElements = context.drawElementsInstanced = () => {
    drawn.push(sent);
    ice.push(frost);
  };
  const renderer = new THREE.WebGLRenderer({ canvas, context });
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera();
  camera.position.z = 5;
  const paint = new MeshStandardMaterial(); // from the copy of Three the game's own files load under Node
  installIllustratedSurface(paint);
  const geometry = new THREE.PlaneGeometry(0.2, 0.2);
  const ships = [0, 1, 2].map(i => {
    const ship = new THREE.Group();
    ship.add(new THREE.Mesh(geometry, paint));
    ship.position.x = i / 4;
    ship.children[0].renderOrder = i;
    scene.add(ship);
    return ship;
  });
  const guard = createUnreadyDrawableGuard(renderer, { isRevealed: () => true, disarmOnSettle: true });
  const draw = () => {
    guard.hide(scene);
    try { renderer.render(scene, camera); } finally { guard.restore(); }
  };
  let binds = 0;
  const setMaterial = renderer.state.setMaterial;
  renderer.state.setMaterial = (...args) => { binds++; setMaterial(...args); };
  ships[0].userData.cryoFrost = 0.7;
  ships[2].userData.cryoFrost = 0.25;
  markPlowRim(ships[1], 0.5);
  draw();
  assert.equal(binds, 1, 'adjacent illustrated hulls share their material binding');
  assert.deepEqual(ice.splice(0), [0.7, 0, 0.25]);
  assert.deepEqual(drawn.splice(0), [0, 0.5, 0], 'only the ship on the haul');
  markPlowRim(ships[1], 0); markPlowRim(ships[0], 0.25);
  scene.sfFrostActive = false;
  draw();
  assert.deepEqual(ice.splice(0), [0, 0, 0]);
  assert.deepEqual(drawn.splice(0), [0.25, 0, 0], 'the mark moves with the haul');

  scene.remove(...ships);
  const plates = new THREE.Group();
  for (let i = 0; i < 4; i++) plates.add(new THREE.Mesh(geometry, paint));
  scene.add(plates);
  freezeStaticChildMatrices(plates);
  draw();
  markPlowRim(plates, 0.5);
  draw();
  assert.deepEqual(drawn, [0, 0.5], 'like plates are one draw, and it wears their mark');
  renderer.dispose();
});

test('settled opaque runs keep each pose and break on hooks, shadow changes, layout changes and winding', () => {
  const { canvas, context } = createContext([
    { name: 'modelMatrix', type: 0x8b5c, size: 1 },
    { name: 'normalMatrix', type: 0x8b5b, size: 1 },
    { name: 'receiveShadow', type: 0x8b56, size: 1 },
  ]);
  const renderer = new THREE.WebGLRenderer({ canvas, context });
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(60, 2, .1, 100);
  camera.position.z = 20;
  const material = new THREE.MeshLambertMaterial();
  const geometry = new THREE.PlaneGeometry(0.5, 0.5);
  const submissions = [];
  let pose, normal, winding, shadow, stateChanges = 0, hooks = 0;
  context.uniformMatrix4fv = (_, transpose, data) => { pose = data[12]; };
  context.uniformMatrix3fv = (_, transpose, data) => { normal = data[0]; };
  context.uniform1i = (_, value) => { shadow = value; };
  const setMaterial = renderer.state.setMaterial;
  renderer.state.setMaterial = (paint, clockwise) => {
    stateChanges++;
    winding = clockwise;
    setMaterial(paint, clockwise);
  };
  context.drawElements = () => submissions.push([pose, normal, winding, shadow]);
  context.drawElementsInstanced = context.drawElements;
  for (let i = 0; i < 12; i++) {
    const mesh = i === 10 ? new THREE.InstancedMesh(geometry, material, 1)
      : new THREE.Mesh(i % 2 ? geometry.clone() : geometry, material);
    mesh.renderOrder = i;
    mesh.receiveShadow = i >= 4;
    mesh.position.x = i;
    if (i === 6) mesh.scale.x = -1;
    if (i === 8) mesh.onBeforeRender = () => { hooks++; };
    scene.add(mesh);
  }
  renderer.render(scene, camera);
  const full = submissions.splice(0);
  assert.equal(full.length, 12);
  assert.equal(stateChanges, 12);
  stateChanges = 0;
  const guard = createUnreadyDrawableGuard(renderer, { isRevealed: () => true, disarmOnSettle: true });
  guard.hide(scene);
  try { renderer.render(scene, camera); } finally { guard.restore(); }
  assert.deepEqual(submissions, full);
  assert.equal(hooks, 2);
  assert.equal(stateChanges, 8, 'one state bind per compatible run, preserving all twelve draws');
  renderer.dispose();
});

test('different solid paints share shadow setup without losing sides, custom depth or poses', t => {
  const { canvas, context } = createContext([{ name: 'modelMatrix', type: 0x8b5c, size: 1 }]);
  const renderer = new THREE.WebGLRenderer({ canvas, context });
  t.after(() => renderer.dispose());
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera();
  const sun = new THREE.DirectionalLight();
  camera.position.z = sun.position.z = 5;
  sun.castShadow = true;
  sun.shadow.mapSize.set(16, 16);
  scene.add(sun);
  const geometry = new THREE.PlaneGeometry(.2, .2);
  const custom = new THREE.MeshDepthMaterial();
  let hooks = 0;
  for (let i = 0; i < 12; i++) {
    const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial());
    mesh.castShadow = true;
    mesh.position.x = i / 8;
    if (i === 4) mesh.material.shadowSide = THREE.FrontSide;
    if (i === 6) mesh.onBeforeShadow = () => { hooks++; };
    if (i === 8) mesh.customDepthMaterial = custom;
    if (i === 9) mesh.scale.x = -1;
    scene.add(mesh);
  }
  const draws = [];
  const setMaterial = renderer.state.setMaterial;
  let bindings = 0, depth, side, flipped, x;
  renderer.state.setMaterial = (material, clockwise) => {
    depth = material.isMeshDepthMaterial && material;
    if (depth) { bindings++; side = depth.side; flipped = clockwise; }
    setMaterial(material, clockwise);
  };
  context.uniformMatrix4fv = (_, transpose, data) => { x = data[12]; };
  context.drawElements = () => { if (depth) draws.push([x, side, flipped, depth === custom]); };
  renderer.render(scene, camera);
  const regular = draws.splice(0);
  assert.equal(regular.length, 12);
  assert.equal(bindings, 12);
  bindings = 0;
  renderer.__sfRawFlightScene = scene;
  renderer.render(scene, camera);
  assert.deepEqual(draws, regular);
  assert.equal(bindings, 8);
  assert.equal(hooks, 2);
});

test('a matrix uniform tracks its uploaded precision through in-place edits and replacement', () => {
  const { canvas, context } = createContext([{ name: 'basis', type: 0x8b5c, size: 1 }]);
  const writes = [];
  context.uniformMatrix4fv = (name, transpose, data) => writes.push([...data]);
  const renderer = new THREE.WebGLRenderer({ canvas, context });
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera();
  camera.position.z = 5;
  const basis = { value: new THREE.Matrix4().makeTranslation(1, 0, 0) };
  const material = new THREE.ShaderMaterial({ uniforms: { basis } });
  scene.add(new THREE.Mesh(new THREE.PlaneGeometry(), material));
  renderer.render(scene, camera);
  basis.value.elements[12] += Number.EPSILON;
  renderer.render(scene, camera);
  basis.value.elements[12] = 2;
  renderer.render(scene, camera);
  basis.value = new Float32Array(16);
  renderer.render(scene, camera);
  assert.deepEqual(writes.map(row => row[12]), [1, 2, 0]);
  assert.deepEqual(writes[2], Array(16).fill(0));
  renderer.dispose();
});

test('ordinary projection retains fifty rows across append and repairs a swapped resource in place', async () => {
  const { canvas, context } = createContext();
  const renderer = new THREE.WebGLRenderer({ canvas, context });
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 30);
  const group = new THREE.Group();
  scene.add(group);
  const geo = new THREE.PlaneGeometry();
  const mat = new THREE.MeshBasicMaterial();
  const add = () => {
    const child = new THREE.Mesh(geo, mat);
    child.position.z = -5;
    child.updateMatrix();
    child.matrixAutoUpdate = false;
    group.add(child);
    return child;
  };
  for (let i = 0; i < 50; i++) add();
  freezeStaticChildMatrices(group);
  const key = Symbol.for('spaceface.staticProjectionGroup');
  const original = group[key].slice();
  const extra = add();
  await Promise.resolve();
  assert.equal(group[key].length, 51);
  assert.ok(original.every((row, i) => row === group[key][i]));
  assert.equal(group[key][50].object, extra);
  const changed = group.children[15];
  changed.visible = false;
  changed.material = mat.clone();
  changed.geometry = geo.clone();
  renderer.render(scene, camera);
  assert.equal(group[key][15], original[15], 'a hidden part defers resource checks');
  changed.visible = true;
  renderer.render(scene, camera);
  assert.equal(group[key][15].material, changed.material);
  assert.equal(group[key][15].geometry, changed.geometry);
  assert.ok(original.every((row, i) => i === 15 || row === group[key][i]));
  group.remove(group.children[1]);
  await Promise.resolve();
  assert.equal(group[key][1], original[2]);
  assert.equal(group[key][14].object, changed);
  assert.equal(group[key][49].object, extra);
});

test('frozen prop rows submit only their live pool on the first draw and resume after handback', () => {
  const { canvas, context } = createContext();
  const renderer = new THREE.WebGLRenderer({ canvas, context });
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera();
  const geometry = new THREE.PlaneGeometry(), material = new THREE.MeshBasicMaterial();
  // Bound as the player's build binds it: that build has no window.SF to read the game from.
  const state = { render: { liveSectorGpuAdmission: true } };
  const unbind = bindAuthoredPartsRuntime(renderer, scene, () => state);
  try {
    const lamps = [-1, 1].map(x => {
      const owner = new THREE.Group(), prop = new THREE.Group(), lamp = new GameMesh(geometry, material);
      owner.position.set(x, 0, -5);
      owner.userData.authoredAssetState = 'authored';
      prop.userData.staticPropPoolEligible = true;
      prop.userData.placeId = 'place_rock_slag_pebble';
      lamp.name = 'LOD0_Beacon_Amber';
      prop.add(lamp, new THREE.Object3D(), new THREE.Object3D(), new THREE.Object3D());
      owner.add(prop);
      scene.add(owner);
      freezeStaticChildMatrices(owner);
      poolStaticPropLeaves(scene, owner);
      return { owner, lamp };
    });
    syncAuthoredInstancePools(scene, {});
    assert.ok(lamps.every(({ lamp }) => lamp.isMesh === false && lamp.userData.spacefaceInstanceProxy));
    const draw = () => {
      const observation = beginOpeningFirstDrawObservation(renderer, { plan: { scene } });
      renderer.render(scene, camera);
      return observation.finish().draws.map(row => row.object.id);
    };
    const carrier = scene.children.find(child => child.isInstancedMesh);
    assert.equal(carrier?.count, 2);
    assert.deepEqual(draw(), [carrier.id]);
    for (const { owner } of lamps) unpoolStaticPropLeaves(scene, owner);
    assert.deepEqual(draw(), lamps.map(({ lamp }) => lamp.id));
  } finally {
    unbind();
    renderer.dispose();
  }
});

test('retained group projection preserves draw sequence with live visibility, layers and stale rows', async () => {
  const { canvas, context } = createContext();
  const renderer = new THREE.WebGLRenderer({ canvas, context });
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 30);
  const container = new THREE.Group();
  scene.add(container);
  container.layers.set(2);
  const geometry = new THREE.PlaneGeometry();
  const material = new THREE.MeshBasicMaterial({ transparent: true });
  const observed = [];
  const add = (name, x, parent = container) => {
    const object = new THREE.Mesh(geometry, material);
    object.position.set(x, 0, -5);
    object.updateMatrix();
    object.matrixAutoUpdate = false;
    object.onBeforeRender = () => observed.push(name);
    parent.add(object);
    return object;
  };
  const hull = add('hull', 0);
  const prop = add('prop', 0);
  add('outside camera', 80);
  const hidden = add('hidden', 0);
  hidden.visible = false;
  const layer = add('other layer', 0);
  layer.layers.set(1);
  const draw = () => {
    observed.length = 0;
    renderer.render(scene, camera);
    return observed.slice();
  };
  assert.deepEqual(draw(), ['hull', 'prop']);
  admitStaticProjectionGroup(container);
  assert.deepEqual(draw(), ['hull', 'prop']);

  prop.material = material.clone();
  add('nested', 0, hull);
  const swapped = container.children[0];
  container.children[0] = container.children[1];
  container.children[1] = swapped;
  renderer.sortObjects = false;
  layer.layers.enable(0);
  assert.deepEqual(draw(), ['prop', 'hull', 'nested', 'other layer']);
  container.visible = false;
  assert.deepEqual(draw(), []);
  container.remove(hidden);
  container.visible = true;
  assert.deepEqual(draw(), ['prop', 'hull', 'nested', 'other layer']);
  const staging = new THREE.Group();
  staging.add(prop);
  container.add(prop);
  await Promise.resolve();
  assert.deepEqual(draw(), ['hull', 'nested', 'other layer', 'prop']);
  invalidateStaticProjectionGroup(container);
  assert.deepEqual(draw(), ['hull', 'nested', 'other layer', 'prop']);
  renderer.dispose();
});

test('prewarmed deck and hull programs reject out-of-range lights before attenuation', () => {
  const recipes = flightProgramFactory.declaredPrograms();
  for (const name of ['body', 'illustrated', 'triplanar', 'steel']) {
    const recipe = recipes.find(row => row.surface === name);
    assert.ok(recipe, name);
    const source = recipe.fragmentShader;
    for (const light of ['pointLight', 'spotLight']) {
      const assign = source.indexOf(`${light} = ${light}s[ i ];`);
      const end = source.indexOf('#pragma unroll_loop_end', assign);
      assert.ok(assign >= 0 && end > assign, `${name} ${light}`);
      const body = source.slice(assign, end);
      const range = body.indexOf(`${light}.distance <= 0.0 || dot( sfToLight, sfToLight ) <= ${light}.distance * ${light}.distance`);
      assert.ok(range > body.indexOf('vec3 sfToLight =') && range >= 0, `${name} ${light} keeps infinite lights`);
      assert.ok(range < body.indexOf('LightInfo('), `${name} ${light} gates Three's own attenuation`);
      if (light === 'pointLight') {
        assert.match(body, /if \( directLight.visible \) \{ RE_Direct/);
        assert.match(body, /UNROLLED_LOOP_INDEX >= NUM_POINT_LIGHT_SHADOWS/);
      } else {
        // The pilot's twin reflectors shape only a visible spot, before
        // the same guarded lighting call. Dark lamps skip both operations.
        assert.match(body, /if \( directLight.visible \) \{\s*#if \( UNROLLED_LOOP_INDEX == 0 \)/);
        assert.match(body, /directLight\.color \*= [^;]*sfLens;\s*\}\s*#endif\s*RE_Direct/);
        assert.match(body, /UNROLLED_LOOP_INDEX >= NUM_SPOT_LIGHT_SHADOWS \+ NUM_SPOT_LIGHT_MAPS - NUM_SPOT_LIGHT_SHADOWS_WITH_MAPS/);
        assert.match(body, /texture2D\( spotLightMap/);
      }
    }
  }
});

test('shared flight frame uploads once per changed camera or projection without refreshing materials', () => {
  const { canvas, context, draws } = createContext();
  const uniformWrites = [], shaders = [];
  const frameStores = [], boundStores = [], released = new Set();
  let uploadTarget, framePoint;
  context.uniformBlockBinding = (_, index, point) => {
    if (index === flightBlocks.SfFlightFrame) framePoint = point;
  };
  context.bindBuffer = (target, buffer) => {
    if (target === context.UNIFORM_BUFFER) uploadTarget = buffer;
  };
  context.bindBufferBase = (target, point, buffer) => {
    if (target !== context.UNIFORM_BUFFER) return;
    uploadTarget = buffer;
    if (point === framePoint) boundStores.push(buffer);
  };
  context.deleteBuffer = buffer => released.add(buffer);
  context.shaderSource = (_, source) => shaders.push(source);
  context.bufferSubData = (target, offset, data) => {
    if (target === context.UNIFORM_BUFFER) uniformWrites.push(data.slice());
    if (target === context.UNIFORM_BUFFER && data.length === 48) frameStores.push(uploadTarget);
  };
  const renderer = new THREE.WebGLRenderer({ canvas, context });
  renderer.spacefaceProgramFactory = flightProgramFactory;
  renderer.toneMapping = THREE.NeutralToneMapping;
  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(0xff0000, 2, 25);
  scene.add(new THREE.PointLight(0xffffff, 1));
  const geometry = new THREE.PlaneGeometry();
  const materials = [
    new THREE.MeshStandardMaterial({ color: 0xff0000 }),
    new THREE.MeshStandardMaterial({ color: 0x0000ff, toneMapped: false, alphaTest: 0.5 }),
  ];
  for (const material of materials) scene.add(new THREE.Mesh(geometry, material));
  const perspective = new THREE.PerspectiveCamera(50, 1, 0.1, 100);
  perspective.position.set(0, 0, 5);
  const orthographic = new THREE.OrthographicCamera(-2, 2, 2, -2, 0.1, 100);
  orthographic.position.set(0, 0, 5);
  const frameWrites = () => uniformWrites.filter(data => data.length === 48);
  const materialWrites = () => uniformWrites.filter(data => data.length === 64);
  const assertFrame = (frame, camera, isOrthographic) => {
    assert.deepEqual([...frame.slice(0, 16)], [...new Float32Array(camera.projectionMatrix.elements)]);
    assert.deepEqual([...frame.slice(16, 32)], [...new Float32Array(camera.matrixWorldInverse.elements)]);
    const position = new THREE.Vector3().setFromMatrixPosition(camera.matrixWorld);
    assert.deepEqual([...frame.slice(32, 35)], [...new Float32Array(position.toArray())]);
    assert.equal(new Int32Array(frame.buffer, frame.byteOffset, frame.length)[35], isOrthographic ? 1 : 0);
  };

  renderer.render(scene, perspective);
  assert.equal(draws.length, 2, 'both planes paint on the first pass');
  assert.equal(frameWrites().length, 1, 'both paints share one frame upload');
  assert.equal(materialWrites().length, 2, 'each material uploads its block once');
  assertFrame(frameWrites()[0], perspective, false);
  assert.deepEqual([...frameWrites()[0].slice(36, 46)], [1, 0, 0, 0, 2, 25, 1, 0, 1, 1]);
  assert.deepEqual(materialWrites().map(row => [...row.slice(13, 16)]), [[1, 0, 0], [0, 0, 1]],
    'tone-map eligibility and cutouts stay per material');
  const folded = shaders.filter(source => source.includes('uniform SfFlightMaterial'));
  assert.ok(folded.length >= 2);
  for (const shader of folded) {
    assert.match(shader, /layout\(std140\) uniform SfFlightFrame/);
    assert.doesNotMatch(shader, /uniform \w+ (?:projectionMatrix|viewMatrix|cameraPosition|isOrthographic|fogColor|fogDensity|fogNear|fogFar|toneMappingExposure);/);
  }
  const physical = folded.find(source => source.includes('BRDF_GGX_Clearcoat'));
  assert.ok(physical?.includes('if ( material.clearcoat > 0.0 ) clearcoatSpecularDirect += ccIrradiance'));
  assert.ok(physical.includes('if ( clearcoat > 0.0 ) clearcoatRadiance += getIBLRadiance'));
  assert.ok(physical.includes('if ( clearcoat > 0.0 ) clearcoatSpecularIndirect +='));
  assert.ok(physical.includes('if ( pointLight.color != vec3(0.0) ) {'), 'the expanded point slot checks its uniform color');
  assert.match(physical, /#if \( 0 >= 0 \)\s+vec3 sfToLight = pointLight.position - geometryPosition;/,
    'Three resolves the ordinary first point slot to a range check before getPointLightInfo');
  assert.ok(physical.indexOf('dot( sfToLight, sfToLight )') < physical.indexOf('getPointLightInfo( pointLight,'));
  assert.ok(/if \(sfFlightDetail\.y > 0\.5\) \{\s*#ifdef USE_NORMALMAP_OBJECTSPACE/.test(physical),
    'the normal lookup and tangent calculation share the draw-uniform gate');

  renderer.render(scene, perspective);
  assert.equal(frameWrites().length, 1, 'an unchanged camera has no further frame upload');

  const cachedMaterials = materialWrites().length;
  perspective.position.set(2, 1, 6);
  renderer.render(scene, perspective);
  assert.equal(frameWrites().length, 2, 'camera motion uploads a new frame');
  assert.equal(materialWrites().length, cachedMaterials, 'camera motion adds no material uploads');
  assertFrame(frameWrites()[1], perspective, false);

  perspective.fov = 60;
  perspective.updateProjectionMatrix();
  renderer.render(scene, perspective);
  assert.equal(frameWrites().length, 3, 'changing projection uploads a new frame');
  assert.equal(materialWrites().length, cachedMaterials, 'projection change adds no material uploads');
  assertFrame(frameWrites()[2], perspective, false);

  orthographic.position.set(-1, 2, 5);
  orthographic.updateProjectionMatrix();
  renderer.render(scene, orthographic);
  assert.equal(frameWrites().length, 4, 'switching to the orthographic camera uploads a new frame');
  assert.equal(materialWrites().length, cachedMaterials, 'camera switch adds no material uploads');
  assertFrame(frameWrites()[3], orthographic, true);

  scene.fog.far = 30;
  renderer.toneMappingExposure = 0.5;
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.render(scene, orthographic);
  assert.equal(frameWrites().length, 5);
  assert.deepEqual([...frameWrites()[4].slice(40, 46)], [2, 30, 0.5, 0, 0, 0]);
  assert.equal(materialWrites().length, cachedMaterials, 'output changes do not dirty each material');
  assert.equal(new Set(frameStores).size, 3, 'camera motion cycles through three independent stores');
  assert.strictEqual(frameStores[3], frameStores[0]);
  assert.strictEqual(frameStores[4], frameStores[1]);
  assert.equal(boundStores.length, frameStores.length);
  frameStores.forEach((buffer, i) => assert.strictEqual(buffer, boundStores[i]));
  renderer.resetState();
  renderer.render(scene, orthographic);
  assert.equal(frameWrites().length, 5, 'restoring GL bindings preserves the last camera data');
  assert.equal(boundStores.length, 6);
  assert.strictEqual(boundStores[5], frameStores[4]);
  geometry.dispose();
  for (const material of materials) material.dispose();
  renderer.dispose();
  assert.ok(frameStores.every(buffer => released.has(buffer)));
});

test('switching flight programs uploads only the material whose bound wear layout changes', () => {
  const { canvas, context, draws } = createContext();
  const writes = [];
  context.bufferSubData = (target, offset, data) => {
    if (target === context.UNIFORM_BUFFER && data.length === flightProgramFactory.materialFloats) writes.push(data.slice());
  };
  const renderer = new THREE.WebGLRenderer({ canvas, context });
  renderer.spacefaceProgramFactory = flightProgramFactory;
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera();
  camera.position.z = 5;
  const geometry = new THREE.PlaneGeometry();
  const paints = [new THREE.MeshStandardMaterial(), new THREE.MeshStandardMaterial()];
  for (const paint of paints) {
    paint.onBeforeCompile = shader => {
      const alternate = paint === paints[1] && shader.numPointLights > 0;
      shader.uniforms.sfWearSize = { value: new THREE.Vector3(1, 2, alternate ? 5 : 3) };
    };
    scene.add(new THREE.Mesh(geometry, paint));
  }
  const light = new THREE.PointLight();
  renderer.render(scene, camera);
  scene.add(light);
  renderer.render(scene, camera);
  scene.remove(light);
  renderer.render(scene, camera);
  assert.equal(draws.length, 6);
  assert.deepEqual(writes.map(row => row[50]), [3, 3, 5, 3], 'both the new and the restored layout reach the GPU');
  geometry.dispose();
  for (const paint of paints) paint.dispose();
  renderer.dispose();
});

// Observe the actual indexed store at draw time, including the implicit
// generic binding made by bindBufferBase before a bufferSubData upload.
function observeLightBuffers(gl) {
  const programs = new Map(), indexed = new Map(), writes = [], draws = [], released = new Set();
  let active, upload;
  gl.useProgram = program => { active = program; };
  gl.uniformBlockBinding = (program, index, point) => {
    if (index === flightBlocks.SfFlightLights) programs.set(program, point);
  };
  gl.bindBuffer = (target, buffer) => { if (target === gl.UNIFORM_BUFFER) upload = buffer; };
  gl.bindBufferBase = (target, point, buffer) => {
    if (target === gl.UNIFORM_BUFFER) indexed.set(point, upload = buffer);
  };
  gl.bufferSubData = (target, offset, data) => {
    if (target !== gl.UNIFORM_BUFFER || upload !== indexed.get(programs.get(active))) return;
    writes.push(upload.values = data.slice());
  };
  gl.drawElements = () => draws.push(indexed.get(programs.get(active))?.values);
  gl.deleteBuffer = buffer => released.add(buffer);
  return { programs, indexed, writes, draws, released };
}

test('lit flight draws share the view rig, keep shadow units and republish changed lights after restore', () => {
  const { canvas, context } = createContext([{ name: 'spotShadowMap[0]', type: 0x8b62, size: 2 }]);
  context.SAMPLER_2D_SHADOW = 0x8b62;
  const { programs, indexed, writes, draws, released } = observeLightBuffers(context);
  const shaders = [], shadowUnits = [];
  context.shaderSource = (_, source) => {
    if (source.includes('uniform SfFlightLights')) shaders.push(source);
  };
  context.uniform1iv = (name, units) => shadowUnits.push([name, ...units]);
  const renderer = new THREE.WebGLRenderer({ canvas, context });
  let packs = 0;
  renderer.spacefaceProgramFactory = { ...flightProgramFactory, writeLightBlock(block, lights) {
    packs++;
    flightProgramFactory.writeLightBlock(block, lights);
  } };
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;
  const body = flightProgramFactory.declaredPrograms().find(p => p.surface === 'body');
  renderer.compileFlightPrograms([body]);
  const rig = source => source.match(/layout\(std140\) uniform SfFlightLights \{[^}]+\};/)[0];
  const baked = rig(shaders.pop());
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera();
  camera.position.z = 5;
  const key = new THREE.DirectionalLight(0xff0000, 2);
  key.position.set(1, 0, 0);
  const point = new THREE.PointLight(0x00ff00, 3, 7, 1.5);
  point.position.set(1, 2, 3);
  const spot = new THREE.SpotLight(0x0000ff, 4, 11, Math.PI / 3, 0.5, 2.5);
  spot.position.set(0, 3, 0);
  const second = new THREE.SpotLight(0xffffff, 5);
  spot.castShadow = second.castShadow = true;
  scene.add(new THREE.AmbientLight(0xffffff, .25), key, new THREE.DirectionalLight(),
    point, new THREE.PointLight(), spot, second);
  const geometry = new THREE.PlaneGeometry();
  const hull = new THREE.MeshStandardMaterial(), deck = new THREE.MeshPhongMaterial({ alphaTest: .5 });
  scene.add(new THREE.Mesh(geometry, hull), new THREE.Mesh(geometry, deck));
  renderer.render(scene, camera);
  assert.equal(programs.size, 2);
  assert.equal(new Set(programs.values()).size, 1);
  assert.equal(packs, 1);
  assert.equal(writes.length, 1);
  const [first] = writes;
  assert.equal(draws.length, 2);
  assert.ok(draws.every(data => data === first), 'both programs see the upload before drawing');
  assert.equal(first.length, 76);
  assert.deepEqual([...first.slice(0, 12)], [.25, .25, .25, 0, 1, 0, 0, 0, 2, 0, 0, 0]);
  assert.deepEqual([...first.slice(20, 29)], [1, 2, -2, 0, 0, 3, 0, 7, 1.5]);
  assert.deepEqual([...first.slice(44, 59)], [0, 3, -5, 0, 0, 1, 0, 0, 0, 0, 4, 11, 2.5, .5, Math.fround(Math.cos(Math.PI / 6))]);
  assert.equal(first[68], 5, 'second spot starts at a 16-float stride');
  assert.deepEqual(shadowUnits, [['spotShadowMap[0]', 0, 1], ['spotShadowMap[0]', 0, 1]]);
  assert.equal(shaders.length, 2);
  for (const source of shaders) {
    assert.equal(rig(source), baked);
    assert.doesNotMatch(source, /uniform \w+ (?:ambientLightColor|directionalLights|pointLights|spotLights)\b/);
    assert.match(source, /uniform sampler2DShadow spotShadowMap\[ 2 \];/);
  }
  renderer.render(scene, camera);
  assert.equal(writes.length, 1, 'unchanged rig reuses its store');
  point.intensity = 6;
  renderer.render(scene, camera);
  assert.equal(packs, 3, 'one pack per pass across both programs');
  assert.equal(writes.length, 2);
  assert.equal(writes[1][25], 6, 'intensity changes with the same camera and layout');
  const other = new THREE.OrthographicCamera(-2, 2, 2, -2, .1, 100);
  other.position.z = 9;
  other.rotation.z = Math.PI / 2;
  renderer.render(scene, other);
  assert.equal(writes.length, 3);
  assert.equal(writes[2][5], -1, 'direction rotates into the current view');
  assert.deepEqual([...writes[2].slice(20, 23)], [2, -1, -6]);
  indexed.clear();
  renderer.resetState();
  renderer.render(scene, other);
  assert.equal(writes.length, 3);
  assert.strictEqual(draws.at(-1), writes[2], 'reset rebinds the last valid store');
  canvas.emit('webglcontextlost', { preventDefault() {} });
  canvas.emit('webglcontextrestored');
  renderer.render(scene, other);
  assert.equal(writes.length, 4);
  assert.deepEqual(writes[3], writes[2]);
  assert.strictEqual(draws.at(-1), writes[3]);
  const restored = [...indexed.values()].find(buffer => buffer.values === writes[3]);
  renderer.dispose();
  assert.ok(released.has(restored));
});

test('light matrices survive material switches, update in place and republish after context loss', () => {
  const { canvas, context, draws } = createContext([
    { name: 'directionalShadowMatrix[0]', type: 0x8b5c, size: 1 },
    { name: 'spotLightMatrix[0]', type: 0x8b5c, size: 1 },
    { name: 'spotLightShadows[0].shadowBias', type: 0x1406, size: 1 },
  ]);
  const uploads = [], biases = [];
  context.uniformMatrix4fv = (name, transpose, data) => uploads.push([name, data[12]]);
  context.uniform1f = (name, value) => biases.push(value);
  const renderer = new THREE.WebGLRenderer({ canvas, context });
  renderer.spacefaceProgramFactory = flightProgramFactory;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.autoUpdate = false;
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera();
  camera.position.z = 5;
  const sun = new THREE.DirectionalLight(), lamp = new THREE.SpotLight();
  sun.castShadow = lamp.castShadow = true;
  sun.shadow.matrix.makeTranslation(1, 0, 0);
  lamp.shadow.matrix.makeTranslation(2, 0, 0);
  scene.add(sun, lamp);
  const geometry = new THREE.PlaneGeometry();
  for (let i = 0; i < 8; i++) scene.add(new THREE.Mesh(geometry, new THREE.MeshStandardMaterial()));
  renderer.render(scene, camera);
  renderer.render(scene, camera);
  assert.equal(draws.length, 16);
  assert.deepEqual(uploads, [['directionalShadowMatrix[0]', 1], ['spotLightMatrix[0]', 2]]);
  lamp.shadow.matrix.elements[12] = 3;
  lamp.shadow.bias = 0.0125;
  renderer.render(scene, camera);
  assert.equal(uploads.length, 3);
  assert.deepEqual(uploads[2], ['spotLightMatrix[0]', 3]);
  assert.deepEqual(biases, [0, 0.0125]);
  canvas.emit('webglcontextlost', { preventDefault() {} });
  canvas.emit('webglcontextrestored');
  renderer.render(scene, camera);
  assert.deepEqual(uploads.slice(3), [['directionalShadowMatrix[0]', 1], ['spotLightMatrix[0]', 3]]);
  renderer.dispose();
});

test('a nested lit pass restores the parent rig on the same camera, including equal-sized layouts', () => {
  const { canvas, context } = createContext();
  const { writes, draws } = observeLightBuffers(context);
  const renderer = new THREE.WebGLRenderer({ canvas, context });
  renderer.spacefaceProgramFactory = flightProgramFactory;
  const camera = new THREE.PerspectiveCamera();
  camera.position.z = 5;
  const geometry = new THREE.PlaneGeometry(), paint = new THREE.MeshStandardMaterial();
  const outer = new THREE.Scene(), inner = new THREE.Scene();
  const last = new THREE.Mesh(geometry, paint);
  last.renderOrder = 1;
  outer.add(new THREE.AmbientLight(0xffffff, 1), new THREE.DirectionalLight(), new THREE.DirectionalLight(),
    new THREE.Mesh(geometry, paint), last);
  const a = new THREE.DirectionalLight(), b = new THREE.DirectionalLight();
  inner.add(new THREE.AmbientLight(0xffffff, 2), a, b, new THREE.Mesh(geometry, paint));
  last.onBeforeRender = () => renderer.render(inner, camera);
  renderer.render(outer, camera);
  assert.deepEqual(draws.map(data => data[0]), [1, 2, 1]);
  const parent = writes.at(-1);
  inner.remove(a, b);
  inner.add(new THREE.SpotLight());
  renderer.render(outer, camera);
  assert.deepEqual(draws.slice(3).map(data => data[0]), [1, 2, 1]);
  assert.equal(writes.length, 4, 'only the new layout uploads on the second render');
  assert.equal(writes[3].length, parent.length, 'one spot takes the space of two directionals');
  assert.strictEqual(draws.at(-1), parent, 'returning to the original layout rebinds the parent store');
  renderer.dispose();
});

test('the transmission target and main view each sample the rig once without copying identical bytes', () => {
  const { canvas, context } = createContext();
  const { writes, draws } = observeLightBuffers(context);
  const renderer = new THREE.WebGLRenderer({ canvas, context });
  const targets = [];
  renderer.spacefaceProgramFactory = { ...flightProgramFactory, writeLightBlock(block, lights) {
    targets.push(renderer.getRenderTarget());
    flightProgramFactory.writeLightBlock(block, lights);
  } };
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera();
  camera.position.z = 5;
  const geometry = new THREE.PlaneGeometry();
  scene.add(new THREE.PointLight(), new THREE.Mesh(geometry, new THREE.MeshStandardMaterial()),
    new THREE.Mesh(geometry, new THREE.MeshPhysicalMaterial({ transmission: .5 })));
  renderer.render(scene, camera);
  assert.equal(targets.length, 2);
  assert.ok(targets[0]?.isWebGLRenderTarget);
  assert.equal(targets[1], null);
  assert.equal(writes.length, 1);
  assert.equal(draws.length, 3);
  assert.ok(draws.every(data => data === writes[0]));
  renderer.dispose();
});

test('a stock fallback still uploads numeric light uniforms through Three', () => {
  const { canvas, context } = createContext([
    { name: 'ambientLightColor', type: 0x8b51, size: 1 },
    { name: 'directionalLights[0].direction', type: 0x8b51, size: 1 },
    { name: 'pointLights[0].color', type: 0x8b51, size: 1 },
    { name: 'spotLights[0].distance', type: 0x1406, size: 1 },
  ]);
  const writes = new Map();
  context.uniform3fv = (name, values) => writes.set(name, [...values]);
  context.uniform3f = (name, ...values) => writes.set(name, values);
  context.uniform1f = (name, value) => writes.set(name, value);
  const renderer = new THREE.WebGLRenderer({ canvas, context });
  renderer.spacefaceProgramFactory = flightProgramFactory;
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera();
  camera.position.z = 5;
  const material = new THREE.MeshStandardMaterial();
  useStockProgram(material);
  scene.add(new THREE.Mesh(new THREE.PlaneGeometry(), material), new THREE.AmbientLight(0xffffff, .5),
    new THREE.DirectionalLight(), new THREE.PointLight(0xff0000, 2), new THREE.SpotLight(0xffffff, 1, 12));
  renderer.render(scene, camera);
  assert.equal(renderer.properties.get(material).currentProgram.sfLightLayout, undefined);
  assert.deepEqual(writes.get('ambientLightColor'), [.5, .5, .5]);
  assert.deepEqual(writes.get('directionalLights[0].direction'), [0, 1, 0]);
  assert.deepEqual(writes.get('pointLights[0].color'), [2, 0, 0]);
  assert.equal(writes.get('spotLights[0].distance'), 12);
  renderer.dispose();
});

test('a program in use lets its two shaders go, and one that failed to link keeps them for the report', () => {
  for (const linked of [true, false]) {
    const { canvas, context } = createContext(linked ? undefined : []);
    const attached = new Map(), get = context.getProgramParameter;
    context.createShader = type => ({ type });
    context.attachShader = (program, shader) => attached.set(program, [...(attached.get(program) ?? []), shader]);
    context.detachShader = (program, shader) => attached.set(program, attached.get(program).filter(s => s !== shader));
    context.getProgramParameter = (program, key) => !linked && key === context.ACTIVE_ATTRIBUTES ? 0 : get(program, key);
    const renderer = new THREE.WebGLRenderer({ canvas, context });
    renderer.debug.checkShaderErrors = false; // as in the game
    const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera();
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(), new THREE.MeshBasicMaterial());
    scene.add(mesh);
    renderer.compile(scene, camera);
    const program = renderer.properties.get(mesh.material).currentProgram;
    const [vertex, fragment] = attached.get(program.program);
    program.getUniforms(); program.getAttributes();
    assert.deepEqual(attached.get(program.program), linked ? [] : [vertex, fragment]);
    assert.equal(program.fragmentShader, linked ? null : fragment);
    renderer.dispose();
  }
});
