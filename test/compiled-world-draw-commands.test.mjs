import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from '../vendor/three.module.js';
import { createUnreadyDrawableGuard, installFlightGpuCounters, fallBackFromFailedProgram } from '../src/render/pipelineReadiness.js';
import { flightProgramFactory } from '../src/render/programTable.js';
import { releaseStaticBatchGeometryForObject } from '../src/render/staticBatchGeometryCache.js';
import { beginOpeningFirstDrawObservation } from '../src/render/residencyManager.js';
import { freezeStaticChildMatrices } from '../src/render/staticChildMatrices.js';
import {
  admitCompiledProjectionGroup, admitCompiledRigidLayout, createCompiledWorldDrawCommands,
  invalidateCompiledProjectionGroup, invalidateCompiledRigidLayout,
} from '../src/render/compiledWorldDrawCommands.js';

test('compiled object/group rows are reused across passes and intersect the live indexed range', () => {
  const table = createCompiledWorldDrawCommands();
  const object = {};
  const sourceMaterial = {};
  const geometry = { index: { count: 30 }, drawRange: { start: 2, count: 24 } };
  const group = { start: 6, count: 24, materialIndex: 0 };
  const row = table.resolve(object, geometry, sourceMaterial, group);

  assert.deepEqual([row.start, row.count], [6, 20]);
  assert.strictEqual(table.resolve(object, geometry, sourceMaterial, group), row);
  assert.notStrictEqual(table.resolve({}, geometry, sourceMaterial, group), row);
  assert.notStrictEqual(table.resolve(object, geometry, sourceMaterial, { ...group }), row);

  geometry.index = { count: 15 };
  assert.strictEqual(table.resolve(object, geometry, sourceMaterial, group), row);
  assert.strictEqual(row.index, geometry.index);
  assert.deepEqual([row.start, row.count], [6, 9]);

  group.start = -3;
  group.count = 6;
  assert.deepEqual([table.resolve(object, geometry, sourceMaterial, group).start, row.count], [2, 1]);
  const whole = table.resolve(object, geometry, sourceMaterial, null);
  assert.deepEqual([whole.start, whole.count], [2, 13]);
});

test('row reflects a material or geometry replacement and declines unsupported dispatch', () => {
  const table = createCompiledWorldDrawCommands();
  const object = {};
  const geometry = { index: { count: 9 }, drawRange: { start: 0, count: Infinity } };
  const first = {};
  const next = {};
  const row = table.resolve(object, geometry, first, null);

  assert.strictEqual(table.resolve(object, geometry, next, null), row);
  assert.strictEqual(row.sourceMaterial, next);
  assert.equal(table.resolve(object, geometry, { wireframe: true }, null), null);
  assert.equal(table.resolve(object, { ...geometry, index: null }, next, null), null);
  assert.notStrictEqual(table.resolve(object, { ...geometry }, next, null), row);
});

function createContext() {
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
  const uniforms = [{ name: 'map', type: 0x8b5e, size: 1 }];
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
  renderer.spacefaceProgramFactory = flightProgramFactory;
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
  assert.equal(polls, 1, 'both new draws share one outstanding link');
  assert.equal(render.flightGpu.programLinks, 1);
  assert.equal(render.drawMisses.lateCompile, 1);
  assert.equal(renderer.renderLists.get(scene, 0).refused.has(effect), true);
  pending = false;
  await new Promise(resolve => setTimeout(resolve, 0));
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
  context.getUniformBlockIndex = (_program, name) => ({ SfFlightMaterial: 0, SfFlightFrame: 1 }[name] ?? 0);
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
  context.getUniformBlockIndex = (_, name) => name === 'SfFlightMaterial' ? 0 : 1;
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
  leaf.position.x = 100;
  leaf.updateMatrix();
  draw();
  assert.equal(draws.length, 6, 'editing a plate retires the stale aggregate and copy matrices');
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
  const { projectionGroupKey: key } = createCompiledWorldDrawCommands();
  const original = group[key].slice();
  const extra = add();
  await Promise.resolve();
  assert.equal(group[key].length, 51);
  assert.ok(original.every((row, i) => row === group[key][i]));
  assert.equal(group[key][50].object, extra);
  const changed = group.children[15];
  changed.material = mat.clone();
  changed.geometry = geo.clone();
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
  admitCompiledProjectionGroup(container);
  const commands = createCompiledWorldDrawCommands();
  const draw = (retained = false) => {
    observed.length = 0;
    if (retained) renderer.renderCompiledWorld(scene, camera, commands);
    else renderer.render(scene, camera);
    return observed.slice();
  };
  assert.deepEqual(draw(), ['hull', 'prop']);
  assert.deepEqual(draw(true), ['hull', 'prop']);
  assert.equal(commands.metrics.projectionGroups, 1);
  assert.equal(commands.metrics.projectionMeshes, 5);

  prop.material = material.clone();
  add('nested', 0, hull);
  const swapped = container.children[0];
  container.children[0] = container.children[1];
  container.children[1] = swapped;
  renderer.sortObjects = false;
  layer.layers.enable(0);
  assert.deepEqual(draw(), ['prop', 'hull', 'nested', 'other layer']);
  assert.deepEqual(draw(true), ['prop', 'hull', 'nested', 'other layer']);
  assert.equal(commands.metrics.projectionMeshes, 8);
  container.visible = false;
  assert.deepEqual(draw(true), []);
  container.remove(hidden);
  container.visible = true;
  assert.deepEqual(draw(true), draw());
  assert.equal(commands.metrics.projectionGroups, 2);
  const staging = new THREE.Group();
  staging.add(prop);
  container.add(prop);
  await Promise.resolve();
  assert.deepEqual(draw(true), draw());
  assert.equal(commands.metrics.projectionGroups, 3, 'admission staging can detach and restore a live child');
  invalidateCompiledProjectionGroup(container);
  assert.deepEqual(draw(true), draw());
  assert.equal(commands.metrics.projectionGroups, 3);
  renderer.dispose();
});

test('compiled indexed draws observe upload callbacks and reuse the current rigid binding lookup', () => {
  function run(compiled) {
    const { canvas, context, draws } = createContext();
    const renderer = new THREE.WebGLRenderer({ canvas, context });
    const target = new THREE.WebGLRenderTarget(8, 8);
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera();
    const geometry = new THREE.PlaneGeometry();
    geometry.setDrawRange(0, 6);
    const texture = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    let uploadCalls = 0;
    texture.onUpdate = () => {
      uploadCalls++;
      geometry.setDrawRange(3, 3);
    };
    texture.needsUpdate = true;
    const material = new THREE.MeshBasicMaterial({ map: texture });
    for (let i = 0; i < 2; i++) {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.renderOrder = i;
      mesh.frustumCulled = false;
      scene.add(mesh);
    }
    renderer.setRenderTarget(target);
    const commands = createCompiledWorldDrawCommands();
    if (compiled) renderer.renderCompiledWorld(scene, camera, commands);
    else renderer.render(scene, camera);
    return { draws, uploadCalls, metrics: commands.metrics };
  }

  const ordinary = run(false);
  const compiled = run(true);
  assert.equal(ordinary.uploadCalls, 1);
  assert.equal(compiled.uploadCalls, 1);
  assert.deepEqual(ordinary.draws.map(([, count, , offset]) => [count, offset]), [[3, 6], [3, 6]]);
  assert.deepEqual(compiled.draws, ordinary.draws);
  assert.equal(compiled.metrics.color, 2);
  assert.equal(compiled.metrics.binding, 1);
});

test('environment-mapped draws keep native program selection while reusing compiled geometry', () => {
  const { canvas, context, draws } = createContext();
  const renderer = new THREE.WebGLRenderer({ canvas, context });
  const target = new THREE.WebGLRenderTarget(8, 8);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera();
  const geometry = new THREE.PlaneGeometry();
  const material = new THREE.MeshStandardMaterial();
  for (let index = 0; index < 2; index++) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.frustumCulled = false;
    scene.add(mesh);
  }
  renderer.setRenderTarget(target);
  const commands = createCompiledWorldDrawCommands();
  renderer.renderCompiledWorld(scene, camera, commands);
  assert.equal(commands.metrics.program, 1);

  const environment = new THREE.Texture();
  scene.environment = environment;
  renderer.render(scene, camera);
  const nativeArgs = draws.splice(0).slice(-2);
  renderer.renderCompiledWorld(scene, camera, commands);
  assert.equal(commands.metrics.program, 1);
  assert.equal(commands.metrics.color, 4);
  assert.deepEqual(draws, nativeArgs);
  environment.dispose();
  target.dispose();
  renderer.dispose();
});

test('an admitted rigid layout skips schema preparation for ordered groups and falls back when replaced', () => {
  const { canvas, context, draws } = createContext();
  const renderer = new THREE.WebGLRenderer({ canvas, context });
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera();
  const geometry = new THREE.PlaneGeometry();
  geometry.clearGroups();
  geometry.addGroup(0, 3, 0);
  geometry.addGroup(3, 3, 0);
  const material = new THREE.MeshBasicMaterial();
  for (let i = 0; i < 2; i++) {
    const mesh = new THREE.Mesh(geometry, [material]);
    mesh.renderOrder = i;
    mesh.frustumCulled = false;
    scene.add(mesh);
  }
  const commands = createCompiledWorldDrawCommands();
  renderer.setRenderTarget(new THREE.WebGLRenderTarget(8, 8));
  renderer.render(scene, camera);
  const reference = draws.splice(0);

  assert.equal(admitCompiledRigidLayout(geometry), false);
  Object.freeze(geometry.attributes);
  assert.equal(admitCompiledRigidLayout(geometry), true);
  renderer.renderCompiledWorld(scene, camera, commands);
  assert.deepEqual(draws.splice(0), reference);
  assert.equal(commands.metrics.layout, 3);

  scene.children[1].position.x = 1;
  renderer.renderCompiledWorld(scene, camera, commands);
  assert.deepEqual(draws.splice(0), reference);
  assert.equal(commands.metrics.layout, 7);

  canvas.emit('webglcontextlost', { preventDefault() {} });
  canvas.emit('webglcontextrestored');
  renderer.setRenderTarget(new THREE.WebGLRenderTarget(8, 8));
  renderer.renderCompiledWorld(scene, camera, commands);
  assert.deepEqual(draws.splice(0), reference);
  assert.equal(commands.metrics.layout, 10);

  geometry.attributes = { ...geometry.attributes, position: geometry.attributes.position.clone() };
  renderer.renderCompiledWorld(scene, camera, commands);
  assert.deepEqual(draws.splice(0), reference);
  assert.equal(commands.metrics.layout, 10);

  Object.freeze(geometry.attributes);
  assert.equal(admitCompiledRigidLayout(geometry), true);
  assert.ok(commands.layoutFor(geometry, geometry.index));
  invalidateCompiledRigidLayout(geometry);
  assert.equal(commands.layoutFor(geometry, geometry.index), null);
  assert.equal(admitCompiledRigidLayout(geometry), true);
  geometry.dispose();
  assert.equal(commands.layoutFor(geometry, geometry.index), null);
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
      assert.match(body, /if \( directLight.visible \) \{ RE_Direct/);
      if (light === 'pointLight') {
        assert.match(body, /UNROLLED_LOOP_INDEX >= NUM_POINT_LIGHT_SHADOWS/);
      } else {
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
  let uploadTarget;
  context.bindBuffer = (target, buffer) => {
    if (target === context.UNIFORM_BUFFER) uploadTarget = buffer;
  };
  context.bindBufferBase = (target, point, buffer) => {
    if (target !== context.UNIFORM_BUFFER) return;
    uploadTarget = buffer;
    boundStores.push(buffer);
  };
  context.deleteBuffer = buffer => released.add(buffer);
  context.shaderSource = (_, source) => shaders.push(source);
  context.getUniformBlockIndex = (_program, name) => ({ SfFlightMaterial: 0, SfFlightFrame: 1 }[name] ?? 0);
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
