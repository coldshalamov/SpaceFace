import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  installShaderLinkReporter, linkHiddenMaterialProgramsWhileHidden, linkCompiledProgramsWhileHidden,
} from '../src/render/shaderLinkReporter.js';
import { compilePipelinesContextSafe } from '../src/render/pipelineReadiness.js';

// Count-0 effect pools (SF_GpuPool_* families, sprite buckets) hide their MATERIAL until the
// first spawn. The opening admission compiles them, but its touch draw cannot reach a hidden
// material, so on the serial-link route the link landed on the first spawn in flight.

const LINK_STATUS = 0x8b82;
const fakeGl = () => ({
  LINK_STATUS,
  isContextLost: () => false,
  getProgramParameter: (_p, pname) => (pname === LINK_STATUS ? true : null),
  getProgramInfoLog: () => '',
  getShaderInfoLog: () => '',
});
function fakeProgram(name) {
  let firstUses = 0; let cached;
  const firstUse = () => { if (cached === undefined) { firstUses += 1; cached = {}; } return cached; };
  return {
    name, type: 'ShaderMaterial', program: { id: name },
    get firstUses() { return firstUses; },
    getUniforms() { return firstUse(); },
    getAttributes() { return firstUse(); },
    isReady: () => true,
  };
}
function setup({ hidden = true, parallel = null } = {}) {
  const props = new Map();
  const listeners = new Map();
  const gl = fakeGl();
  const window = { value: hidden };
  const puffMaterial = { name: 'SF_GpuPool_puff', isMaterial: true, visible: false };
  const hullMaterial = { name: 'Hull', isMaterial: true, visible: true };
  const puff = fakeProgram('SF_GpuPool_puff');
  const hull = fakeProgram('Hull');
  const unrelated = fakeProgram('Other');
  const renderer = {
    debug: { checkShaderErrors: true },
    info: { programs: [] },
    domElement: {
      addEventListener: (type, fn) => listeners.set(type, fn),
      removeEventListener: (type) => listeners.delete(type),
    },
    getContext: () => gl,
    userData: {},
    properties: { get: (m) => { if (!props.has(m)) props.set(m, {}); return props.get(m); } },
    extensions: { get: (name) => (name === 'KHR_parallel_shader_compile' ? parallel : null) },
    compiled: 0,
    compile(subject) {
      this.compiled += 1;
      // three's compile assigns currentProgram per material and ignores material.visible.
      this.properties.get(puffMaterial).currentProgram = puff;
      this.properties.get(hullMaterial).currentProgram = hull;
      return new Set([puffMaterial, hullMaterial]);
    },
  };
  installShaderLinkReporter(renderer);
  renderer.userData.spacefaceHiddenLinkWindow = () => window.value;
  renderer.info.programs.push(puff, hull, unrelated);
  const mesh = { name: 'SF_VFX_gpu_puff_sprite_instances', material: puffMaterial, children: [] };
  const subject = { traverse(fn) { fn(mesh); }, children: [mesh] };
  return { renderer, subject, puff, hull, unrelated, puffMaterial, hullMaterial, window };
}

test('a hidden pool material compiled behind the loading shell is linked right after its compile', async () => {
  const { renderer, subject, puff, hull, unrelated } = setup();
  const result = await compilePipelinesContextSafe(renderer, subject, {}, {});
  assert.equal(result.contextLost, false);
  assert.equal(puff.firstUses, 1, 'the hidden family pays its link under the shell');
  assert.equal(hull.firstUses, 1, 'a compiled visible material links under the shell too (its touch may come after lift)');
  assert.equal(unrelated.firstUses, 0, 'a program this compile did not capture is left alone');
  // A second compile of the same pool pays nothing further.
  await compilePipelinesContextSafe(renderer, subject, {}, {});
  assert.equal(puff.firstUses, 1);
});

test('after the veil releases a hidden pool keeps today\'s first-spawn link', async () => {
  const { renderer, subject, puff, window } = setup();
  window.value = false;
  await compilePipelinesContextSafe(renderer, subject, {}, {});
  assert.equal(puff.firstUses, 0);
});

test('the helper links only hidden materials\' programs and is a no-op without a window', () => {
  const { renderer, puff, hull, puffMaterial, hullMaterial } = setup();
  renderer.properties.get(puffMaterial).currentProgram = puff;
  renderer.properties.get(hullMaterial).currentProgram = hull;
  assert.equal(linkHiddenMaterialProgramsWhileHidden(renderer, new Set([puffMaterial, hullMaterial])), 1);
  assert.equal(puff.firstUses, 1);
  assert.equal(hull.firstUses, 0);
  assert.equal(linkHiddenMaterialProgramsWhileHidden(renderer, [puffMaterial]), 0, 'already linked');
  assert.equal(linkHiddenMaterialProgramsWhileHidden({ userData: {} }, [puffMaterial]), 0);
  assert.equal(linkHiddenMaterialProgramsWhileHidden(null, null), 0);
  assert.equal(linkHiddenMaterialProgramsWhileHidden(renderer, null), 0);
});

test('the KHR route is unchanged: links settle in the driver and are not forced here', () => {
  const src = readFileSync(new URL('../src/render/pipelineReadiness.js', import.meta.url), 'utf8');
  const at = src.indexOf('linkCompiledProgramsWhileHidden(renderer, materials, programs)');
  assert.ok(at > 0);
  const guard = src.lastIndexOf('if (!parallelCompile && materials && materials.size > 0)', at);
  assert.ok(guard > 0 && at - guard < 200);
});

test('linkCompiledProgramsWhileHidden links captured programs and material programs once, only while hidden', () => {
  const { renderer, puff, hull, unrelated, puffMaterial, hullMaterial, window } = setup();
  renderer.properties.get(hullMaterial).currentProgram = hull;
  window.value = false;
  assert.equal(linkCompiledProgramsWhileHidden(renderer, [hullMaterial], new Set([puff])), 0, 'closed window links nothing');
  assert.equal(puff.firstUses + hull.firstUses, 0);
  window.value = true;
  assert.equal(linkCompiledProgramsWhileHidden(renderer, [hullMaterial, puffMaterial], new Set([puff])), 2);
  assert.equal(puff.firstUses, 1);
  assert.equal(hull.firstUses, 1);
  assert.equal(unrelated.firstUses, 0);
  assert.equal(linkCompiledProgramsWhileHidden(renderer, [hullMaterial], new Set([puff])), 0, 'already linked');
  assert.equal(linkCompiledProgramsWhileHidden({ userData: {} }, [hullMaterial], null), 0);
  assert.equal(linkCompiledProgramsWhileHidden(null, null, null), 0);
});

test('a parallel-compile (KHR) renderer never force-links from the compile path', async () => {
  const { renderer, subject, puff, hull } = setup({ parallel: { COMPLETION_STATUS_KHR: 0x91b1 } });
  renderer.getContext().getProgramParameter = (_p, pname) => (pname === LINK_STATUS || pname === 0x91b1 ? true : null);
  await compilePipelinesContextSafe(renderer, subject, {}, {});
  // The KHR route may poll isReady but must not call the hidden-window link helper.
  assert.equal(puff.firstUses, 0);
  assert.equal(hull.firstUses, 0);
});
