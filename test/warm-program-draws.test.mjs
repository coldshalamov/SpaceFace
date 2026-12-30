import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import '../scripts/test-kit/register.mjs';
import { createWarmDrawKit, drawLinkedPrograms, drawProgramOnce, recipeDepthModes } from '../src/render/warmProgramDraws.js';

// A context that remembers what matters: depth switches and samplers at each draw, and what is left bound.
function fakeGl() {
  const draws = [], values = new Map(), points = new Map();
  const state = { mask: true, test: false, program: null, layout: null, made: 0, deleted: 0, signalled: true, lost: false };
  const own = {
    MAX_UNIFORM_BLOCK_SIZE: 'block', ACTIVE_UNIFORMS: 'uniforms', ACTIVE_UNIFORM_BLOCKS: 'blocks', TEXTURE0: 0,
    SIGNALED: 1, isContextLost: () => state.lost, getParameter: () => 64,
    getProgramParameter: (p, what) => (what === 'uniforms' ? p.uniforms.length : p.blocks?.length ?? 0),
    getActiveUniformBlockParameter: (p, i) => p.blocks[i],
    getIndexedParameter: (what, at) => points.get(at)?.[what.replace('UNIFORM_BUFFER_', '')] ?? null,
    bindBufferBase: (_, at, buffer) => { points.set(at, { BINDING: buffer, START: 0, SIZE: 0 }); },
    bindBufferRange: (_, at, buffer, START, SIZE) => { points.set(at, { BINDING: buffer, START, SIZE }); },
    bindVertexArray: layout => { state.layout = layout; },
    enable: what => { if (what === 'DEPTH_TEST') state.test = true; },
    disable: what => { if (what === 'DEPTH_TEST') state.test = false; },
    getActiveUniform: (p, i) => p.uniforms[i],
    getUniformLocation: (p, name) => `${p.name}.${name}`,
    getUniform: (p, at) => values.get(at) ?? 0, uniform1i: (at, value) => values.set(at, value),
    useProgram: p => { state.program = p; }, depthMask: on => { state.mask = on; },
    getSyncParameter: () => (state.signalled ? 1 : 0), fenceSync: () => ({}),
    drawArrays: () => draws.push({ name: state.program.name, depth: state.test ? state.mask ? 'write' : 'test' : 'off',
      units: state.program.uniforms.map(u => values.get(`${state.program.name}.${u.name}`)) }),
  };
  const gl = new Proxy(own, { get: (o, k) => k in o ? o[k]
    : /^create/.test(k) ? () => ({ id: ++state.made }) : /^delete/.test(k) ? () => { state.deleted++; }
      : /^[A-Z0-9_]+$/.test(k) ? k : () => {} });
  return { gl, draws, values, points, state };
}
function fakeRenderer(gl) {
  const seen = { resets: 0, target: 'untouched', alpha: 'untouched' };
  const target = {};
  return { seen, target, info: {}, properties: {}, domElement: { addEventListener() {}, removeEventListener() {} },
    getContext: () => gl, getRenderTarget: () => target, getActiveCubeFace: () => 2, getActiveMipmapLevel: () => 1,
    resetState() { seen.resets++; seen.target = seen.alpha = null; }, setRenderTarget: (...at) => { seen.target = at; },
    getClearAlpha: () => 1, setClearAlpha: a => { seen.alpha = a; } };
}
const program = (name, ...uniforms) => ({ name, uniforms });
const flat = { name: 'map', type: 0x8B5E, size: 1 }, shadow = { name: 'shadow', type: 0x8B62, size: 1 };

// What the game's own materials were seen to use, from a headless run of the shader bake over every row,
// and from reading the places that change a material in play.
const DEPTH_MODES = {
  basic: 'off test write', tool: 'test', sprite: 'test', body: 'test write', 'body-instance': 'write', diffuse: 'test write',
  illustrated: 'test write', 'illustrated-instance': 'write', triplanar: 'write', 'triplanar-instance': 'write', prism: 'write',
  parallax: 'write', steel: 'write', depth: 'write', lambert: 'write', physical: 'write',
  action: 'test', ballistic: 'test', cable: 'off test', composite: 'off', cryo: 'write', dust: 'test', emergent: 'test',
  plume: 'test', radiance: 'test write', refraction: 'off test', ribbon: 'test', rupture: 'test', shield: 'test',
  sky: 'off test write', spark: 'test', target: 'test', trail: 'test',
};
// Rows with no family name, told apart by something only their shader says.
const UNNAMED = [
  ['tDistortion', 'off'], ['uniform vec4 splats', 'off'], ['uBias', 'off'], ['uViewZ', 'off'], ['uConst0', 'off'],
  ['dTheta', 'off'], ['GGX', 'off'], ['backgroundBlurriness', 'off'], ['tEquirect', 'write'],
];

test('every declared program is drawn in the depth modes the game draws it in, and no others', async () => {
  const { flightProgramFactory } = await import('../src/render/programTable.js');
  const recipes = flightProgramFactory.declaredPrograms();
  const counts = { off: 0, test: 0, write: 0 };
  for (const recipe of recipes) {
    const family = recipe.effect || recipe.surface || recipe.shaderID;
    const text = `${recipe.vertexShader}\n${recipe.fragmentShader}\n${Object.keys(recipe.defines || {})}`;
    const accretion = recipe.shaderID === 'physical' && text.includes('bfOrigin');
    const crate = recipe.surface === 'illustrated' && recipe.alphaTest;
    const paintedFloor = family === 'lambert' && recipe.vertexColors;
    const wanted = accretion ? 'test' : crate ? 'write' : paintedFloor ? 'test write' : family ? DEPTH_MODES[family] : UNNAMED.find(([word]) => text.includes(word))?.[1] ?? 'test';
    assert.ok(wanted, `${family} is new: give it a row in warmProgramDraws.js and here`);
    const modes = [...recipeDepthModes(recipe)].sort();
    assert.equal(modes.join(' '), wanted, family || recipe.fragmentShader.slice(0, 80));
    for (const mode of modes) counts[mode]++;
  }
  // One post effect, nine unnamed passes, and the four families that also draw over everything.
  assert.equal(counts.off, 14);
});

test('each depth mode reaches the driver as asked', () => {
  const { gl, draws } = fakeGl();
  const kit = createWarmDrawKit(gl);
  for (const depth of ['write', 'test', 'off']) drawProgramOnce(gl, program('p', flat), kit, depth);
  assert.deepEqual(draws.map(d => d.depth), ['write', 'test', 'off']);
});

test('two kinds of map never share a unit, and the program gets its own units back', () => {
  const { gl, draws, values, state } = fakeGl();
  values.set('rock.map', 3); values.set('rock.shadow', 9);
  drawProgramOnce(gl, program('rock', flat, shadow), createWarmDrawKit(gl), 'write');
  assert.equal(draws.length, 1);
  assert.notEqual(draws[0].units[0], draws[0].units[1]);
  assert.deepEqual([values.get('rock.map'), values.get('rock.shadow')], [3, 9]);
  assert.equal(state.layout, null, 'the empty layout is not left bound');
});

test('shared value blocks come back, also when two of them sit on one point', () => {
  const { gl, points } = fakeGl();
  const page = {}, whole = {};
  points.set(0, { BINDING: page, START: 256, SIZE: 128 }).set(1, { BINDING: whole, START: 0, SIZE: 0 });
  drawProgramOnce(gl, { ...program('rock'), blocks: [0, 0, 1, 2] }, createWarmDrawKit(gl), 'write');
  assert.deepEqual(points.get(0), { BINDING: page, START: 256, SIZE: 128 });
  assert.equal(points.get(1).BINDING, whole);
  assert.equal(points.get(2).BINDING, null);
});

const row = (name, depth = 'write') => ({ program: { program: program(name, flat) }, depth });
const options = { isActive: () => true, isPending: () => false, isDead: () => false };

test('each row is drawn once; the ones a cancelled load leaves wait for the next', async () => {
  const { gl, draws } = fakeGl(), renderer = fakeRenderer(gl);
  let loading = true;
  const linked = [row('hull'), row('glow', 'test'), row('rock')];
  const live = { ...options, isActive: () => loading };
  await drawLinkedPrograms(renderer, linked, { ...live, onDrawn: () => { if (draws.length === 2) loading = false; } });
  assert.deepEqual(draws.map(d => [d.name, d.depth]), [['hull', 'write'], ['glow', 'test']]);
  assert.equal(linked.length, 1);
  loading = true;
  await drawLinkedPrograms(renderer, linked, live);
  assert.deepEqual(draws.map(d => d.name), ['hull', 'glow', 'rock']);
});

test('the target and clear colour are back in place after the last clean-up', async () => {
  const { gl } = fakeGl(), renderer = fakeRenderer(gl);
  await drawLinkedPrograms(renderer, [row('hull')], options);
  assert.equal(renderer.seen.resets, 2, 'once after the draw, once after the kit is thrown away');
  assert.deepEqual(renderer.seen.target, [renderer.target, 2, 1]);
  assert.equal(renderer.seen.alpha, 1);
});

test('the real renderer keeps its clear colour through a pass', async () => {
  const THREE = await import('three');
  const { createHeadlessContext } = await import('../scripts/engine/flight-programs.mjs');
  const { resolveFlightCapabilityProfile } = await import('../src/render/programTable.js');
  const { canvas, gl } = createHeadlessContext(resolveFlightCapabilityProfile('desktop'));
  const renderer = new THREE.WebGLRenderer({ canvas, context: gl });
  renderer.setClearColor(0x0000ff, 1);
  let clear = null;
  gl.clearColor = (...rgba) => { clear = rgba; };
  const target = new THREE.WebGLRenderTarget(4, 4);
  renderer.setRenderTarget(target);
  await drawLinkedPrograms(renderer, [{ program: { program: gl.createProgram() }, depth: 'write' }], options);
  assert.deepEqual(clear, [0, 0, 1, 1]);
  assert.equal(renderer.getRenderTarget(), target);
});

test('a program the driver throws on, or one deleted before its turn, is skipped', async () => {
  const { gl, draws } = fakeGl(), errors = [], gone = row('gone');
  const finished = await drawLinkedPrograms(fakeRenderer(gl), [{ program: { program: null }, depth: 'write' }, gone, row('ok')],
    { ...options, isDead: p => p === gone.program, onError: e => errors.push(e) });
  assert.equal(errors.length, 1);
  assert.equal(finished, true);
  assert.deepEqual(draws.map(d => d.name), ['ok']);
});

// The launch side: a one-program table on a fake renderer.
async function launch(t, { signalled = true } = {}) {
  const readiness = await import('../src/render/pipelineReadiness.js');
  const { getLoadSession, replaceLoadSession } = await import('../src/core/loadSession.js');
  const { gl, draws, state } = fakeGl();
  state.signalled = signalled;
  const renderer = fakeRenderer(gl);
  renderer.spacefaceProgramFactory = { declaredPrograms: () => [] };
  const render = { admissionRunGeneration: 1 }, game = { render, mode: 'loading' };
  const table = readiness.precompileFlightTable(renderer, render);
  const { linked } = table.__flightTableRecord;
  linked.push(row('hull'), row('rock'));
  await table;
  t.after(() => { game.mode = 'title'; });
  return { ...readiness, draws, state, linked, render, game,
    session: () => getLoadSession(render), nextLoad: () => replaceLoadSession({ state: game }, game, { generation: 1, reason: 'mode-loading' }),
    draw: () => readiness.drawFlightTableOnce(renderer, render, () => game.mode === 'loading') };
}

test('the loading screen waits for the first draws, and Play again owes none', async t => {
  const run = await launch(t);
  const work = run.draw();
  assert.equal(run.pendingFatalHardAdmissionGates(run.render, 1), 1, 'the gate counts for the launch');
  await run.waitForFatalHardAdmissionGates(run.render, 1);
  assert.equal(run.draws.length, 2, 'nothing was still owed when the launch went on');
  await work;
  run.nextLoad();
  assert.equal(run.draw(), null);
  assert.equal(run.pendingFatalHardAdmissionGates(run.render, 1), 0);
});

test('a load that replaces another in the middle of a pass waits for the same pass', async t => {
  const run = await launch(t);
  const work = run.draw();
  run.nextLoad();
  assert.equal(run.pendingFatalHardAdmissionGates(run.render, 1), 0);
  assert.equal(run.draw(), work);
  assert.equal(run.draw(), work);
  assert.equal(run.pendingFatalHardAdmissionGates(run.render, 1), 1);
  run.render.admissionRunGeneration = 2;
  run.draw();
  assert.equal(run.pendingFatalHardAdmissionGates(run.render, 2), 1);
  await work;
  assert.equal(run.pendingFatalHardAdmissionGates(run.render, 2), 0);
});

test('leaving the load ends the pass and frees the gate', async t => {
  const run = await launch(t, { signalled: false });
  const work = run.draw();
  run.game.mode = 'title';
  await work;
  assert.equal(run.linked.length, 1);
  assert.equal(run.pendingFatalHardAdmissionGates(run.render, 1), 0);
});

test('a driver that never answers ends the pass, reports no progress and cannot fail or hang the launch', async t => {
  const run = await launch(t, { signalled: false });
  const before = run.session().veil.work.sequence, realNow = performance.now.bind(performance);
  let skipped = 0;
  mock.method(performance, 'now', () => realNow() + (skipped += 9000));
  t.after(() => mock.restoreAll());
  const work = run.draw();
  await work;
  assert.equal(run.draws.length, 1, 'the page is not blocked on a second program');
  assert.equal(run.linked.length, 1);
  assert.equal(run.draw(), null, 'the same load does not try again');
  assert.equal(run.pendingFatalHardAdmissionGates(run.render, 1), 0);
  assert.equal(run.session().veil.hardGateFailure, null);
  assert.ok(run.session().veil.work.sequence - before <= 1, 'only the settled gate counts');
  run.nextLoad();
  run.state.signalled = true;
  await run.draw();
  assert.equal(run.linked.length, 0, 'the next load finishes the list');
});

test('a graphics context lost in the middle of a pass ends it without touching the dead context', async t => {
  const run = await launch(t, { signalled: false });
  const work = run.draw();
  const { deleted } = run.state;
  run.state.lost = true;
  await work;
  assert.equal(run.draws.length, 1);
  assert.equal(run.state.deleted, deleted + 1, 'only the fence is let go; the kit went with the context');
  assert.equal(run.pendingFatalHardAdmissionGates(run.render, 1), 0);
  assert.equal(run.session().veil.hardGateFailure, null);
});
