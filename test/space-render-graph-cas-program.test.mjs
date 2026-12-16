// The render graph's opening program list includes casMaterial. The first-draw gate refuses a frame while any
// listed post material has no linked program, so prepareResources must compile every one of them, CAS active
// or not (a02ccdc8d62 shipped without it and High hung behind the loading veil).
import test from 'node:test';
import assert from 'node:assert/strict';
import { SpaceRenderGraph } from '../src/render/post/spaceRenderGraph.js';

test('prepareResources links both composite destinations and CAS at native and scaled sizes', async () => {
  for (const renderScale of [1, 0.75]) {
    const gl = {};
    const current = new WeakMap();
    const links = [];
    let target = null;
    const renderer = {
      isWebGLRenderer: true, capabilities: { isWebGL2: true }, info: { programs: [] },
      properties: { get: material => current.get(material) },
      getContext: () => gl,
      getRenderTarget: () => target,
      setRenderTarget(next) { target = next; },
      initRenderTarget() {},
      renderQuadPass() {},
      compile(scene) {
        const material = scene.children[0].material;
        const destination = target;
        const program = {
          program: {}, isReady: () => true,
          getUniforms() { links.push([material, destination]); },
        };
        current.set(material, { currentProgram: program });
        this.info.programs.push(program);
      },
    };
    const graph = new SpaceRenderGraph(renderer, {
      ao: false, bloom: false, packedHdr: 'off', sceneSamples: 0, renderScale,
    });
    try {
      graph.setSize(1280, 720);
      const result = await graph.prepareResources();
      assert.equal(result.skipped, false);
      assert.deepEqual(graph.openingProgramMaterials(), [graph.compositeMaterial, graph.casMaterial]);
      assert.deepEqual(links, [
        [graph.compositeMaterial, graph.distortionTarget],
        [graph.compositeMaterial, null],
        [graph.casMaterial, null],
      ]);
      assert.equal(target, null);
      assert.equal(!!graph.casTarget, renderScale < 1);
    } finally { graph.dispose(); }
  }
});
