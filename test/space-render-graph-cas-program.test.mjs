// The render graph's opening program list includes casMaterial. The first-draw gate refuses a frame while any
// listed post material has no linked program, so prepareResources must compile every one of them, CAS active
// or not (a02ccdc8d62 shipped without it and High hung behind the loading veil).
import test from 'node:test';
import assert from 'node:assert/strict';
import { SpaceRenderGraph } from '../src/render/post/spaceRenderGraph.js';

function warmFixture({ casActive }) {
  const programs = new WeakMap();
  const renderer = {
    properties: { get: (material) => programs.get(material) || {} },
    initRenderTarget() {},
    getRenderTarget: () => null,
    setRenderTarget() {},
    compile(scene) {
      scene.traverse((obj) => { if (obj.isMesh) programs.set(obj.material, { currentProgram: { name: obj.material.type } }); });
    },
  };
  const mat = (name) => ({ name, uniforms: {} });
  const target = (name) => ({ texture: { name }, width: casActive ? 640 : 1280, height: casActive ? 360 : 720 });
  return { renderer, programs, mat, target };
}

test('prepareResources links every opening program material, with or without CAS active', async () => {
  for (const casActive of [false, true]) {
    const { renderer, programs, mat, target } = warmFixture({ casActive });
    const meshes = [];
    const scene = { traverse: (fn) => meshes.forEach(fn) };
    const mesh = { isMesh: true, material: null };
    meshes.push(mesh);
    const composite = { ...mat('composite'), type: 'composite' };
    const cas = { ...mat('cas'), type: 'cas' };
    const graph = Object.assign(Object.create(SpaceRenderGraph.prototype), {
      renderer,
      width: 1280, height: 720,
      options: { ao: false, bloom: false, bloomStrength: 0 },
      sceneTarget: target('scene'), distortionTarget: target('distortion'), bloomTargets: [],
      compositeMaterial: composite, casMaterial: cas, gradeMaterial: { ...mat('grade'), type: 'grade' },
      quad: { mesh, scene, camera: {} },
      atmosphere: null,
      _bloomActive: () => false,
      _photoFiltersActive: () => false,
      _casActive: () => casActive,
      _ensureCasTarget() { return target('cas'); },
      _renderComposite() {},
    });
    const linked = [];
    graph.openingProgramMaterials = () => [composite, cas];
    await graph.prepareResources({ yieldToMain: async () => {}, onPreparationStep: () => {} }).catch((e) => {
      // prepareExactShaderProgram needs a real context; the compile set is what this test pins.
      if (!/gl|context|program|undefined|null/i.test(String(e))) throw e;
    });
    for (const material of graph.openingProgramMaterials()) {
      linked.push(material.name);
      assert.ok(programs.get(material)?.currentProgram, `${material.name} has a program after prepareResources (CAS active: ${casActive})`);
    }
    assert.deepEqual(linked, ['composite', 'cas']);
  }
});

test('graph FXAA gate: native single-sampled only — MSAA eligibility or a sampled target retires it', () => {
  const graphWith = ({ sceneW = 1280, sceneH = 720, samples = 0, sceneSamples = 0 } = {}) => Object.assign(
    Object.create(SpaceRenderGraph.prototype), {
      width: 1280, height: 720,
      options: { sceneSamples },
      sceneTarget: { width: sceneW, height: sceneH, samples },
    });
  assert.equal(graphWith()._fxaaActive(), true, 'native raster on a single-sampled target anti-aliases');
  assert.equal(graphWith({ sceneW: 640, sceneH: 360 })._fxaaActive(), false, 'below native is CAS territory');
  assert.equal(graphWith({ samples: 4 })._fxaaActive(), false, 'a multisampled scene target already anti-aliases');
  assert.equal(graphWith({ sceneSamples: 4 })._fxaaActive(), false, 'renderer MSAA eligibility retires FXAA');
});
