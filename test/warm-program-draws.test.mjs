import test from 'node:test';
import assert from 'node:assert/strict';
import { createWarmDrawKit, drawLinkedPrograms, drawProgramOnce, recipeWritesDepth } from '../src/render/warmProgramDraws.js';

// A context that remembers what matters: depth switches and samplers at each draw.
function fakeGl() {
  const draws = [], values = new Map(), state = { mask: true, program: null, made: 0, deleted: 0 };
  const own = {
    MAX_UNIFORM_BLOCK_SIZE: 'block', ACTIVE_UNIFORMS: 'uniforms', ACTIVE_UNIFORM_BLOCKS: 'blocks', TEXTURE0: 0,
    SIGNALED: 1, isContextLost: () => false, getParameter: () => 64,
    getProgramParameter: (p, what) => (what === 'uniforms' ? p.uniforms.length : 0),
    getActiveUniform: (p, i) => p.uniforms[i],
    getUniformLocation: (p, name) => `${p.name}.${name}`,
    getUniform: (p, at) => values.get(at) ?? 0, uniform1i: (at, value) => values.set(at, value),
    useProgram: p => { state.program = p; }, depthMask: on => { state.mask = on; },
    getSyncParameter: () => 1, fenceSync: () => ({}),
    drawArrays: () => draws.push({ name: state.program.name, writes: state.mask,
      units: state.program.uniforms.map(u => values.get(`${state.program.name}.${u.name}`)) }),
  };
  const gl = new Proxy(own, { get: (o, k) => k in o ? o[k]
    : /^create/.test(k) ? () => ({ id: ++state.made }) : /^delete/.test(k) ? () => { state.deleted++; }
      : /^[A-Z0-9_]+$/.test(k) ? k : () => {} });
  return { gl, draws, values, state };
}
const program = (name, ...uniforms) => ({ name, uniforms });
const flat = { name: 'map', type: 0x8B5E, size: 1 }, shadow = { name: 'shadow', type: 0x8B62, size: 1 };

test('solid surfaces are drawn writing depth, effects and sprites only testing it', async () => {
  const { collection } = await import('../src/render/flightPrograms.generated.js');
  for (const recipe of collection) {
    assert.equal(recipeWritesDepth(recipe), ['physical', 'basic', 'lambert', 'phong', 'depth'].includes(recipe.shaderID));
  }
});

test('two kinds of map never share a unit, and the program gets its own units back', () => {
  const { gl, draws, values } = fakeGl();
  values.set('rock.map', 3); values.set('rock.shadow', 9);
  drawProgramOnce(gl, program('rock', flat, shadow), createWarmDrawKit(gl), true);
  assert.equal(draws.length, 1);
  assert.equal(draws[0].writes, true);
  assert.notEqual(draws[0].units[0], draws[0].units[1]);
  assert.deepEqual([values.get('rock.map'), values.get('rock.shadow')], [3, 9]);
});

test('each program is drawn once; the ones a cancelled load leaves wait for the next', async () => {
  const { gl, draws } = fakeGl();
  const target = {}; let resets = 0, seen = null, loading = true;
  const renderer = { getContext: () => gl, getRenderTarget: () => target, getActiveCubeFace: () => 0, getActiveMipmapLevel: () => 0,
    resetState: () => { resets++; }, setRenderTarget: t => { seen = t; } };
  const row = (name, writesDepth) => ({ program: { program: program(name, flat) }, writesDepth });
  const linked = [row('hull', true), row('glow', false), row('rock', true)];
  const options = { isActive: () => loading, isPending: () => false, isDead: () => false };
  await drawLinkedPrograms(renderer, linked, { ...options, onDrawn: () => { if (draws.length === 2) loading = false; } });
  assert.deepEqual(draws.map(d => [d.name, d.writes]), [['hull', true], ['glow', false]]);
  assert.equal(linked.length, 1);
  assert.equal(seen, target);
  assert.ok(resets >= 2);
  loading = true;
  await drawLinkedPrograms(renderer, linked, options);
  assert.deepEqual(draws.map(d => d.name), ['hull', 'glow', 'rock']);
});

test('a program the driver throws on is skipped, not fatal', async () => {
  const { gl, draws } = fakeGl();
  const renderer = { getContext: () => gl, getRenderTarget: () => null, getActiveCubeFace: () => 0, getActiveMipmapLevel: () => 0,
    resetState() {}, setRenderTarget() {} };
  const errors = [];
  await drawLinkedPrograms(renderer, [{ program: { program: null }, writesDepth: true }, { program: { program: program('ok') }, writesDepth: true }],
    { isActive: () => true, isPending: () => false, isDead: () => false, onError: e => errors.push(e) });
  assert.equal(errors.length, 1);
  assert.deepEqual(draws.map(d => d.name), ['ok']);
});
