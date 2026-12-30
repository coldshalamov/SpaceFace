import * as THREE from 'three';
import test from 'node:test';
import { getLoadSession } from '../src/core/loadSession.js';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  installShaderLinkReporter, linkObjectProgramsWhileHidden, prepareExactShaderProgram, programLinkFailed,
  programReadyForDraw, rebindShaderLinkReporter,
} from '../src/render/shaderLinkReporter.js';
import { beginScenePipelineReadinessBatch, createUnreadyDrawableGuard, precompileFlightTable } from '../src/render/pipelineReadiness.js';
import { scheduleDeviceCheck, submitFlightUpload } from '../src/render/gpuQueuePace.js';

const LINK_STATUS = 0x8b82;

function fakeGl({ linked = true, lost = false } = {}) {
  const calls = [];
  return {
    LINK_STATUS,
    calls,
    lost,
    isContextLost() { return this.lost; },
    getProgramParameter(program, pname) {
      calls.push(['getProgramParameter', pname]);
      return pname === LINK_STATUS ? linked : null;
    },
    getProgramInfoLog() {
      calls.push(['getProgramInfoLog']);
      return 'link failed ';
    },
    getShaderInfoLog(shader) {
      calls.push(['getShaderInfoLog', shader]);
      return `${shader} log`;
    },
  };
}

function fakeCanvas() {
  const canvas = new EventTarget();
  canvas.dispatch = type => canvas.dispatchEvent(new Event(type));
  return canvas;
}

// Shaped like three's WebGLProgram: own accessors that run one first-use step between them.
function fakeProgram() {
  let firstUses = 0;
  let cached;
  const firstUse = () => {
    if (cached === undefined) {
      firstUses += 1;
      cached = { discovered: true };
    }
    return cached;
  };
  return {
    name: 'TestMaterial',
    type: 'ShaderMaterial',
    program: { id: 'gl-program' },
    vertexShader: 'vertex',
    fragmentShader: 'fragment',
    get firstUses() { return firstUses; },
    getUniforms() { return firstUse(); },
    getAttributes() { return firstUse(); },
  };
}

function fakeRenderer(gl) {
  return {
    debug: { checkShaderErrors: true },
    info: { programs: [] },
    domElement: fakeCanvas(),
    getContext: () => gl,
  };
}

test('retiring a cold program lets the parallel link settle without keeping its wrapper alive', async () => {
  const gl = fakeGl();
  const renderer = fakeRenderer(gl);
  const completion = 0x91b1;
  const deleted = [];
  gl.getExtension = () => ({ COMPLETION_STATUS_KHR: completion });
  gl.deleteProgram = handle => deleted.push(handle);
  let polls = 0;
  gl.getProgramParameter = (_, pname) => {
    assert.equal(pname, completion);
    return ++polls === 2;
  };
  installShaderLinkReporter(renderer);
  const retire = () => {
    const program = fakeProgram();
    renderer.info.programs.push(program);
    const handle = program.program;
    renderer.info.programs.pop();
    assert.equal(renderer.__sfDeferProgramDelete(program, gl), true);
    program.program = undefined;
    return { handle, program };
  };
  const { handle, program } = retire();
  const turn = () => new Promise(resolve => scheduleDeviceCheck(gl, resolve));
  assert.deepEqual(deleted, []);
  await turn();
  assert.deepEqual(deleted, []);
  await turn();
  assert.deepEqual(deleted, [handle]);
  assert.equal(program.firstUses, 0);
  assert.equal(renderer.userData.spacefaceUnusedPrograms.size, 0);
  retire();
  renderer.domElement.dispatch('webglcontextlost');
  renderer.domElement.dispatch('webglcontextrestored');
  await turn();
  assert.equal(polls, 2);
  assert.deepEqual(deleted, [handle]);
});

test('three log reads are off and a linked program costs one link-status read, once', () => {
  const gl = fakeGl();
  const renderer = fakeRenderer(gl);
  assert.equal(installShaderLinkReporter(renderer), true);
  assert.equal(renderer.debug.checkShaderErrors, false);

  const program = fakeProgram();
  renderer.info.programs.push(program);
  assert.equal(renderer.info.programs.length, 1);
  program.getUniforms();
  program.getUniforms();
  program.getAttributes();

  assert.deepEqual(gl.calls, [['getProgramParameter', LINK_STATUS]]);
  assert.equal(program.firstUses, 1);
});

test('a program that failed to link is reported with its logs and marked not runnable', () => {
  const gl = fakeGl({ linked: false });
  const renderer = fakeRenderer(gl);
  const reports = [];
  const originalError = console.error;
  console.error = (message) => reports.push(String(message));
  try {
    installShaderLinkReporter(renderer);
    const program = fakeProgram();
    renderer.info.programs.push(program);
    program.getAttributes();
    program.getUniforms();

    assert.equal(reports.length, 1);
    assert.match(reports[0], /^THREE\.WebGLProgram: Shader Error/);
    assert.match(reports[0], /Material Name: TestMaterial/);
    assert.match(reports[0], /Program Info Log: link failed\n/);
    assert.match(reports[0], /Vertex Shader Log: vertex log/);
    assert.match(reports[0], /Fragment Shader Log: fragment log/);
    assert.equal(program.diagnostics.runnable, false);
    assert.equal(program.firstUses, 1);
  } finally {
    console.error = originalError;
  }
});

test('programLinkFailed names only programs whose link the reporter marked failed', () => {
  const gl = fakeGl({ linked: false });
  const renderer = fakeRenderer(gl);
  const originalError = console.error;
  console.error = () => {};
  try {
    installShaderLinkReporter(renderer);
    const failed = fakeProgram();
    renderer.info.programs.push(failed);
    assert.equal(programLinkFailed(failed), false, 'before reflection the failure is not yet discovered');
    failed.getAttributes();
    failed.getUniforms();
    assert.equal(programLinkFailed(failed), true, 'reflection marked the link failed');
    assert.equal(programReadyForDraw(failed), false);
    assert.equal(programLinkFailed(fakeProgram()), false, 'unguarded programs never report failed');
  } finally {
    console.error = originalError;
  }
});

test('the rebuilt program list is guarded after a context restore', () => {
  const gl = fakeGl();
  const renderer = fakeRenderer(gl);
  installShaderLinkReporter(renderer);
  renderer.info.programs = [];
  renderer.domElement.dispatch('webglcontextrestored');

  const program = fakeProgram();
  renderer.info.programs.push(program);
  program.getUniforms();
  assert.deepEqual(gl.calls, [['getProgramParameter', LINK_STATUS]]);
});

test('replacement canvas guards new program handles and ignores the retired surface', () => {
  const previousGl = fakeGl();
  const renderer = fakeRenderer(previousGl);
  const previousCanvas = renderer.domElement;
  installShaderLinkReporter(renderer);
  previousCanvas.dispatch('webglcontextlost');
  const newGl = fakeGl();
  renderer.getContext = () => newGl;
  renderer.domElement = fakeCanvas();
  renderer.info.programs = [];
  assert.equal(rebindShaderLinkReporter(renderer), true);
  const newProgram = fakeProgram();
  renderer.info.programs.push(newProgram);
  previousCanvas.dispatch('webglcontextlost');
  assert.equal(renderer.userData.spacefaceUnusedPrograms.size, 1);
  newProgram.getUniforms();
  assert.deepEqual(previousGl.calls, []);
  assert.deepEqual(newGl.calls, [['getProgramParameter', LINK_STATUS]]);
});

test('a lost context or a released program is never queried', () => {
  const gl = fakeGl({ linked: false });
  const renderer = fakeRenderer(gl);
  const reports = [];
  installShaderLinkReporter(renderer, { report: (program) => reports.push(program) });

  gl.lost = true;
  const onLostContext = fakeProgram();
  renderer.info.programs.push(onLostContext);
  onLostContext.getUniforms();

  gl.lost = false;
  const released = fakeProgram();
  released.program = undefined;
  renderer.info.programs.push(released);
  released.getAttributes();

  assert.deepEqual(gl.calls, []);
  assert.deepEqual(reports, []);
  assert.equal(onLostContext.firstUses, 1);
  assert.equal(released.firstUses, 1);
});

test('installing twice guards each program once', () => {
  const gl = fakeGl();
  const renderer = fakeRenderer(gl);
  installShaderLinkReporter(renderer);
  installShaderLinkReporter(renderer);
  const program = fakeProgram();
  renderer.info.programs.push(program);
  program.getUniforms();
  assert.deepEqual(gl.calls, [['getProgramParameter', LINK_STATUS]]);
});

test('a still-linking program is queried once on the draw path, then polled off it', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const COMPLETION_STATUS_KHR = 0x82cf;
  const calls = [];
  let complete = false;
  const gl = {
    LINK_STATUS,
    calls,
    lost: false,
    isContextLost() { return this.lost; },
    getExtension(name) {
      return name === 'KHR_parallel_shader_compile' ? { COMPLETION_STATUS_KHR } : null;
    },
    getProgramParameter(program, pname) {
      calls.push(['getProgramParameter', pname]);
      return pname === COMPLETION_STATUS_KHR ? complete : true;
    },
    getProgramInfoLog() { return ''; },
    getShaderInfoLog() { return ''; },
  };
  const renderer = fakeRenderer(gl);
  installShaderLinkReporter(renderer);
  const program = fakeProgram();
  renderer.info.programs.push(program);
  const completionQueries = () => calls.filter((c) => c[1] === COMPLETION_STATUS_KHR).length;

  // The first bind arms the settle poll; every further bind while the link is in flight
  // answers unsettled without touching the GPU process.
  program.getUniforms();
  program.getUniforms();
  program.getAttributes();
  assert.equal(completionQueries(), 1);
  assert.equal(program.firstUses, 1);
  assert.equal(program.getUniforms.name, 'getUniformsAfterLinkCheck');

  // The shared poll re-asks off the draw path; once the driver finishes, the next bind
  // restores three's accessors and runs the one LINK_STATUS read, exactly as before.
  complete = true;
  t.mock.timers.tick(10);
  program.getUniforms();
  program.getUniforms();
  assert.ok(completionQueries() >= 2);
  assert.deepEqual(calls.filter((c) => c[1] === LINK_STATUS), [['getProgramParameter', LINK_STATUS]]);
  assert.equal(program.getUniforms.name, 'getUniforms');
});

test('unused admission never forces a linking program and services ready siblings within the budget', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const COMPLETION_STATUS_KHR = 0x82cf;
  const gl = fakeGl();
  const complete = new Map();
  const queries = [];
  gl.getExtension = () => ({ COMPLETION_STATUS_KHR });
  gl.getProgramParameter = (handle, pname) => {
    queries.push([handle, pname]);
    return pname === COMPLETION_STATUS_KHR ? complete.get(handle) === true : true;
  };
  const renderer = fakeRenderer(gl);
  installShaderLinkReporter(renderer);
  const linking = fakeProgram();
  const ready = fakeProgram();
  complete.set(ready.program, true);
  renderer.info.programs.push(linking, ready);
  const pool = renderer.userData.spacefaceUnusedPrograms;

  assert.equal(pool.drain(1), 2, 'an incomplete link stays pending');
  assert.equal(linking.firstUses, 0, 'uniform introspection would block on this link');
  assert.equal(ready.firstUses, 0, 'one drain probes at most one program');
  assert.deepEqual(queries, [[linking.program, COMPLETION_STATUS_KHR]]);

  pool.drain(1);
  t.mock.timers.tick(0);
  assert.equal(pool.size, 1, 'a ready sibling must not starve behind the linking program');
  assert.equal(ready.firstUses, 1);
  assert.equal(linking.firstUses, 0);
  complete.set(linking.program, true);
  t.mock.timers.tick(16);
  assert.equal(pool.drain(1), 0);
  assert.equal(linking.firstUses, 1, 'the same program is introspected once it is ready');
  assert.equal(queries.filter(([handle, pname]) => handle === linking.program && pname === LINK_STATUS).length, 1);
});

test('unused admission follows the rebuilt program list after context restoration', () => {
  const renderer = fakeRenderer(fakeGl());
  installShaderLinkReporter(renderer);
  const old = fakeProgram();
  renderer.info.programs.push(old);
  const pool = renderer.userData.spacefaceUnusedPrograms;
  renderer.domElement.dispatch('webglcontextlost');
  renderer.info.programs = [];
  renderer.domElement.dispatch('webglcontextrestored');
  const rebuilt = fakeProgram();
  renderer.info.programs.push(rebuilt);
  assert.equal(pool.size, 1, 'the restored context owns its new program list');
  assert.equal(pool.drain(1), 0);
  assert.equal(rebuilt.firstUses, 1, 'restored programs receive first-use admission');
  assert.equal(old.firstUses, 0, 'dead-generation programs are never queried');
});

test('the flight hard gate waits for link verification and reflection without a presented frame', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const gl = fakeGl();
  let complete = false;
  gl.getExtension = () => ({ COMPLETION_STATUS_KHR: 0x91b1 });
  gl.getProgramParameter = (_handle, key) => key === LINK_STATUS ? true : complete;
  const renderer = fakeRenderer(gl);
  installShaderLinkReporter(renderer);
  const program = fakeProgram();
  renderer.spacefaceProgramFactory = { declaredPrograms: () => [{}] };
  renderer.compileFlightPrograms = () => {
    renderer.info.programs.push(program);
    return [program];
  };
  const render = {};
  const table = precompileFlightTable(renderer, render);
  await Promise.resolve();
  t.mock.timers.tick(0);
  assert.equal(getLoadSession(render).veil.hardGates.size, 1);
  assert.equal(program.firstUses, 0);
  complete = true;
  t.mock.timers.tick(10);
  assert.ok((await table).has(program));
  assert.equal(program.firstUses, 1);
  assert.equal(getLoadSession(render).veil.hardGates.size, 0);
});

test('scene, unused and exact owners share one poll per handle per turn while an upload and cancellation progress', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  t.mock.method(performance, 'now', () => 0); // per-turn counts must not depend on machine load
  const gl = fakeGl();
  const renderer = fakeRenderer(gl);
  const program = fakeProgram(), alias = fakeProgram();
  alias.program = program.program;
  let complete = false, polls = 0, status = 0, uploads = 0;
  gl.getExtension = () => ({ COMPLETION_STATUS_KHR: 0x91b1 });
  gl.getProgramParameter = (handle, key) => {
    assert.equal(handle, program.program);
    if (key === LINK_STATUS) { status++; return true; }
    polls++;
    return complete;
  };
  installShaderLinkReporter(renderer);
  program.isReady = () => gl.getProgramParameter(program.program, 0x91b1);
  renderer.info.programs.push(program, alias);
  renderer.renderBufferDirect = () => {};
  createUnreadyDrawableGuard(renderer);
  const owner = new AbortController();
  const cancelled = assert.rejects(prepareExactShaderProgram(renderer, alias, { signal: owner.signal }),
    { name: 'AbortError' });
  const kept = prepareExactShaderProgram(renderer, program);
  const batch = beginScenePipelineReadinessBatch(renderer);
  try {
    batch.join(gl, [alias], () => {});
    const drain = batch.drain();
    const upload = submitFlightUpload(renderer, () => ++uploads);
    assert.equal(renderer.__sfDeferSelectedProgram(program), true);
    renderer.userData.spacefaceUnusedPrograms.drain(1);
    t.mock.timers.tick(0);
    assert.equal(await upload, 1);
    assert.deepEqual([polls, status, program.firstUses], [1, 0, 0]);
    assert.equal(renderer.__sfDeferSelectedProgram(program), true);
    assert.equal(polls, 1, 'draw guard must not query the pending handle again');
    owner.abort();
    await cancelled;
    t.mock.timers.tick(10);
    assert.equal(polls, 2, 'the remaining owners still share a single poll');
    complete = true;
    t.mock.timers.tick(10);
    await Promise.all([kept, drain]);
    assert.equal(renderer.__sfDeferSelectedProgram(program), false);
    assert.deepEqual([polls, status, program.firstUses + alias.firstUses], [3, 1, 1]);
    t.mock.timers.tick(100);
    assert.equal(polls, 3, 'no orphan poll survives completion');
  } finally { batch.close(); }
});

test('a timed-out exact owner cannot fail or cancel a later deadline for the same handle', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const gl = fakeGl();
  const renderer = fakeRenderer(gl);
  let complete = false;
  gl.getExtension = () => ({ COMPLETION_STATUS_KHR: 0x91b1 });
  gl.getProgramParameter = (_handle, key) => key === LINK_STATUS || complete;
  installShaderLinkReporter(renderer);
  const program = fakeProgram();
  renderer.info.programs.push(program);
  const timedOut = assert.rejects(prepareExactShaderProgram(renderer, program, { timeoutMs: 0 }),
    { code: 'SHADER_LINK_TIMEOUT' });
  const kept = prepareExactShaderProgram(renderer, program);
  t.mock.timers.tick(0);
  await timedOut;
  assert.equal(program.firstUses, 0);
  complete = true;
  t.mock.timers.tick(10);
  await kept;
  assert.equal(program.firstUses, 1);
});

test('the vendored three still has the program internals the reporter relies on', () => {
  const three = readFileSync(new URL('../vendor/three.module.js', import.meta.url), 'utf8');
  assert.match(three, /if \( renderer\.debug\.checkShaderErrors \) \{\s*const programInfoLog = gl\.getProgramInfoLog\( program \)/);
  assert.match(three, /this\.getUniforms = function \(\) \{\s*if \( cachedUniforms === undefined \) \{[^}]*onFirstUse\( this \);/);
  assert.match(three, /this\.getAttributes = function \(\) \{\s*if \( cachedAttributes === undefined \) \{[^}]*onFirstUse\( this \);/);
  assert.match(three, /this\.vertexShader = glVertexShader;\s*this\.fragmentShader = glFragmentShader;/);
  assert.match(three, /programs\.push\( program \);/);
  assert.match(three, /info\.programs = programCache\.programs;/);
});

test('unused programs are tracked and drained one at a time; released and used ones drop out (oc1v7)', t => {
  t.mock.method(performance, 'now', () => 0); // the 2 ms turn cap must not depend on machine load
  const gl = fakeGl();
  const renderer = fakeRenderer(gl);
  installShaderLinkReporter(renderer);
  const a = fakeProgram(); const b = fakeProgram(); const c = fakeProgram();
  renderer.info.programs.push(a, b, c);
  const pool = renderer.userData.spacefaceUnusedPrograms;
  assert.equal(pool.size, 3);
  b.getUniforms();
  assert.equal(pool.size, 2, 'a drawn program is no longer unused');
  renderer.info.programs.splice(renderer.info.programs.indexOf(c), 1);
  assert.equal(pool.size, 1, 'a released program is dropped');
  assert.equal(pool.drain(1), 0);
  assert.equal(a.firstUses, 1, 'drain ran the first use');
  assert.equal(pool.drain(1), 0);
  assert.equal(a.firstUses, 1);
});

test('exact target preparation waits for readiness and retires old context programs', async () => {
  const completion = 0x91b1;
  let complete = false;
  const gl = fakeGl();
  gl.getExtension = () => ({ COMPLETION_STATUS_KHR: completion });
  gl.getProgramParameter = (_program, parameter) => parameter === completion ? complete : true;
  const renderer = fakeRenderer(gl);
  installShaderLinkReporter(renderer);
  const screenProgram = fakeProgram();
  const offscreenSibling = fakeProgram();
  renderer.info.programs.push(offscreenSibling, screenProgram);
  const preparing = prepareExactShaderProgram(renderer, screenProgram);
  complete = true;
  await Promise.resolve();
  assert.equal(screenProgram.firstUses, 0, 'a ready link waits for a task before checking again');
  await preparing;
  await prepareExactShaderProgram(renderer, screenProgram);
  assert.equal(screenProgram.firstUses, 1);
  assert.equal(offscreenSibling.firstUses, 0);

  complete = false;
  const retired = fakeProgram();
  renderer.info.programs.push(retired);
  const rejected = assert.rejects(prepareExactShaderProgram(renderer, retired), { name: 'AbortError' });
  renderer.domElement.dispatch('webglcontextlost');
  renderer.info.programs = [];
  renderer.domElement.dispatch('webglcontextrestored');
  await rejected;
  assert.equal(retired.firstUses, 0);
  complete = true;
  const recoveredProgram = fakeProgram();
  renderer.info.programs.push(recoveredProgram);
  await prepareExactShaderProgram(renderer, recoveredProgram);
  assert.equal(recoveredProgram.firstUses, 1);
});

test('exact admission checks link status after an unchecked draw-path first use', async () => {
  const completion = 0x91b1;
  let complete = false;
  const gl = fakeGl();
  gl.getExtension = () => ({ COMPLETION_STATUS_KHR: completion });
  gl.getProgramParameter = (_program, parameter) => parameter === completion ? complete : false;
  const renderer = fakeRenderer(gl);
  const failures = [];
  installShaderLinkReporter(renderer, { report: program => failures.push(program) });
  const program = fakeProgram();
  renderer.info.programs.push(program);
  program.getUniforms();
  assert.equal(renderer.userData.spacefaceUnusedPrograms.size, 0);
  assert.equal(failures.length, 0);

  complete = true;
  await assert.rejects(prepareExactShaderProgram(renderer, program), /exact shader program is unavailable/);
  assert.deepEqual(failures, [program]);
});

function khrWorld(khr) {
  const gl = fakeGl();
  const state = { done: false };
  gl.getExtension = () => (khr ? { COMPLETION_STATUS_KHR: 0x91b1 } : null);
  gl.getProgramParameter = (_handle, parameter) => (parameter === LINK_STATUS ? true : state.done);
  const renderer = fakeRenderer(gl);
  installShaderLinkReporter(renderer, { report() {} });
  return { gl, renderer, state };
}

test('a hidden-window link is paid before the caller publishes, even with the device queue busy', () => {
  const { gl, renderer } = khrWorld(false);
  renderer.userData.spacefaceHiddenLinkWindow = () => true;
  const program = fakeProgram();
  renderer.info.programs.push(program);
  const material = {};
  renderer.properties = { get: subject => (subject === material ? { currentProgram: program } : undefined) };
  scheduleDeviceCheck(gl, () => {}, 0);
  assert.equal(linkObjectProgramsWhileHidden(renderer, { traverse: visit => visit({ material }) }), 1);
  assert.equal(program.firstUses, 1);
});

test('a program the draw already reflected is not hidden again while its check is queued', () => {
  const { gl, renderer, state } = khrWorld(true);
  const program = fakeProgram();
  program.isReady = () => state.done;
  renderer.info.programs.push(program);
  state.done = true;
  scheduleDeviceCheck(gl, () => {}, 0);
  program.getUniforms();
  assert.equal(programReadyForDraw(program), true);
});

test('a stamped program whose link failed is still refused by the guard and hidden by the walk', () => {
  const gl = fakeGl({ linked: false });
  const renderer = fakeRenderer(gl);
  const admissions = [];
  const draws = [];
  renderer.userData = {
    spacefaceQueuePipelineAdmission(subject) { admissions.push(subject); return Promise.resolve({}); },
  };
  renderer.renderBufferDirect = () => { draws.push(1); return 'drawn'; };
  const material = new THREE.MeshStandardMaterial();
  const geometry = new THREE.BoxGeometry();
  const mesh = new THREE.Mesh(geometry, material);
  const scene = new THREE.Scene();
  scene.add(mesh);
  const program = fakeProgram();
  program.isReady = () => true;
  const rec = { currentProgram: program, __sfAdmittedProgram: program };
  renderer.properties = { get: () => rec };
  const originalError = console.error;
  console.error = () => {};
  try {
    installShaderLinkReporter(renderer);
    renderer.info.programs.push(program);
    program.getAttributes();
    program.getUniforms();
    assert.equal(programLinkFailed(program), true);
    const guard = createUnreadyDrawableGuard(renderer);
    guard.hide(scene);
    try {
      assert.equal(mesh.layers.mask, 0, 'the walk hides a stamped program whose link failed');
    } finally { guard.restore(); }
    renderer.__sfPresentedPass = true;
    const refusalsBefore = renderer.__sfCompileRefusalCount || 0;
    assert.equal(renderer.renderBufferDirect(null, scene, geometry, material, mesh, null), 'drawn');
    assert.equal((renderer.__sfCompileRefusalCount || 0), refusalsBefore + 1,
      'the guard counts the stamped failure as an admission miss, not a clean draw');
    assert.deepEqual(admissions, [mesh], 'pipeline admission is queued for the failed program');
    assert.equal(draws.length, 1);
  } finally {
    console.error = originalError;
    geometry.dispose(); material.dispose();
  }
});

test('a warm-cached stamped variant is refused once its link failure is discovered', () => {
  const gl = fakeGl({ linked: false });
  const renderer = fakeRenderer(gl);
  const admissions = [];
  renderer.userData = {
    spacefaceQueuePipelineAdmission(subject) { admissions.push(subject); return Promise.resolve({}); },
  };
  renderer.renderBufferDirect = () => 'drawn';
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  const material = new THREE.MeshStandardMaterial();
  const geometry = new THREE.BoxGeometry();
  const mesh = new THREE.Mesh(geometry, material);
  const scene = new THREE.Scene();
  scene.add(mesh);
  const program = fakeProgram();
  program.isReady = () => true;
  const rec = { currentProgram: program, __sfAdmittedProgram: program };
  renderer.properties = { get: () => rec };
  const originalError = console.error;
  console.error = () => {};
  try {
    installShaderLinkReporter(renderer);
    renderer.info.programs.push(program);
    const guard = createUnreadyDrawableGuard(renderer);
    renderer.__sfPresentedPass = true;
    const draw = () => renderer.renderBufferDirect(null, scene, geometry, material, mesh, null);
    assert.equal(draw(), 'drawn', 'before reflection the stamped variant draws cleanly');
    assert.equal(renderer.__sfCompileRefusalCount || 0, 0);
    assert.ok(rec.__sfWarmVariants?.length > 0, 'the clean draw filled the warm cache');
    program.getAttributes();
    program.getUniforms();
    assert.equal(programLinkFailed(program), true);
    assert.equal(draw(), 'drawn');
    assert.equal(renderer.__sfCompileRefusalCount || 0, 1, 'warm reuse of a failed variant is an admission miss');
    assert.deepEqual(admissions, [mesh], 'pipeline admission is queued for the failed variant');
  } finally {
    console.error = originalError;
    geometry.dispose(); material.dispose();
  }
});
