import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { readAcceptedFrameLedger, setFrameCostAblation } from '../scripts/lib/frameCostDiag.mjs';
import { summarizeDrawCpuStages } from '../scripts/lib/cpuProfileSummary.mjs';

test('the post-window ledger counts accepted world draws and restores native owners', async t => {
  const timer = { TIME_ELAPSED_EXT: 1, GPU_DISJOINT_EXT: 2 };
  let currentQuery = null;
  let nextQuery = 0;
  const deleted = [];
  const gl = { TRIANGLES: 4, drawingBufferWidth: 1280, drawingBufferHeight: 720,
    QUERY_RESULT_AVAILABLE: 3, QUERY_RESULT: 5,
    useProgram() {}, bindTexture() {}, bindFramebuffer() {},
    getExtension: () => timer, getParameter: () => false,
    getQuery: () => currentQuery, createQuery: () => ++nextQuery,
    beginQuery(_, query) { currentQuery = query; }, endQuery() { currentQuery = null; },
    getQueryParameter(query, param) { return param === this.QUERY_RESULT_AVAILABLE ? true : query * 1e6; },
    deleteQuery(query) { deleted.push(query); },
  };
  const world = { traverseVisible(visit) { visit({ isLight: true, type: 'PointLight' }); } };
  const target = { width: 640, height: 360, texture: { name: 'bright', format: 1023, type: 1016 } };
  const body = {};
  let activeTarget = null;
  const render = {
    getContext: () => gl,
    getRenderTarget: () => activeTarget,
    setRenderTarget(next) { activeTarget = next; gl.bindFramebuffer(); },
    info: { update() {}, reset() {} },
    renderBufferDirect() { this.info.update(9, gl.TRIANGLES, 2); },
    shadowMap: { render() { render.renderBufferDirect(null, world, null, null, body); } },
    render(scene) {
      this.info.reset();
      if (scene === world) this.shadowMap.render();
      this.info.update(6, gl.TRIANGLES, 1);
    },
    renderQuadPass(scene) { this.lastQuadMaterial = scene?.children?.[0]?.material?.name ?? null; },
  };
  const owner = {
    renderer: render, scene: world,
    drawPreparedFrame(accepted) {
      gl.useProgram();
      gl.bindTexture();
      render.render(world, {});
      render.setRenderTarget(target);
      render.setRenderTarget(target);
      render.render({}, { isOrthographicCamera: true });
      render.renderQuadPass({ children: [{ material: { name: 'Downsample' } }] }, {});
      render.setRenderTarget(null);
      render.renderQuadPass({ children: [{ material: { name: 'Composite' } }] }, {});
      return accepted;
    },
  };
  const originalDraw = owner.drawPreparedFrame;
  const originalBindings = gl.bindTexture;
  const originalInfo = render.info.update;
  const originalQuad = render.renderQuadPass;
  globalThis.window = { SF: { state: { run: { wave: 4 } }, registry: new Map([['render', owner]]) } };
  t.after(() => { delete globalThis.window; });

  const result = readAcceptedFrameLedger({ frames: 1 });
  assert.equal(owner.drawPreparedFrame(false), false);
  assert.deepEqual(new Set(deleted), new Set([1, 2]), 'refused queries release their budget immediately');
  assert.equal(owner.drawPreparedFrame(true), true);
  const { status, rows, gpuTiming } = await result;
  assert.equal(status, 'captured');
  assert.equal(rows.length, 1);
  const [row] = rows;
  assert.equal(row.wave, 4);
  assert.equal(row.drawCalls, 3);
  assert.equal(row.triangles, 10);
  assert.equal(row.programSwitches, 1);
  assert.equal(row.textureBinds, 1);
  assert.equal(row.framebufferBinds, 3);
  assert.equal(row.renderTargetSwitches, 2);
  assert.equal(row.shadowBodies, 1);
  assert.deepEqual(row.visibleLightsByKind, { PointLight: 1 });
  assert.deepEqual(row.passes.map(pass => [pass.purpose, pass.width, pass.height, pass.draws]), [
    ['world', 1280, 720, 2], ['screen-space', 640, 360, 1],
  ]);
  assert.deepEqual(row.fullscreenPasses.map(pass => [pass.material, pass.target, pass.width, pass.height]), [
    ['Downsample', 'bright', 640, 360], ['Composite', 'canvas', 1280, 720],
  ], 'the fast quad funnel is the full-screen pass owner, including the canvas composite');
  assert.equal(gpuTiming.captured, 2);
  assert.deepEqual(row.passes.map(pass => pass.gpuMs), [3, 4]);
  assert.deepEqual(deleted.slice(2), [3, 4], 'the accepted queries are disposed after reading');
  assert.equal(owner.drawPreparedFrame, originalDraw);
  assert.equal(gl.bindTexture, originalBindings);
  assert.equal(render.info.update, originalInfo);
  assert.equal(render.renderQuadPass, originalQuad);
});

test('a frame ablation leaves live owners intact and restores the original state', t => {
  const machinery = { visible: true, name: 'Foundry machines' };
  const door = { visible: true, name: 'Foundry blast door leaves' };
  const key = { isLight: true, layers: { mask: 1 } };
  const other = { isLight: true, layers: { mask: 5 } };
  const root = { parent: {}, children: [machinery, door, key, other] };
  const owner = {
    renderer: {}, _foundrySet: { root }, _keyLight: key,
    scene: { traverse(visit) { for (const light of [key, other]) visit(light); } },
  };
  globalThis.window = { SF: { registry: new Map([['render', owner]]) } };
  t.after(() => { delete globalThis.window; });

  assert.deepEqual(setFrameCostAblation('world0'), { status: 'active', variant: 'world0', affected: 1 });
  assert.equal(machinery.visible, false);
  assert.equal(door.visible, true);
  assert.equal(setFrameCostAblation('lights1').status, 'unavailable');
  setFrameCostAblation(null);
  assert.equal(machinery.visible, true);
  assert.equal(setFrameCostAblation('lights1').status, 'active');
  assert.equal(key.layers.mask, 1);
  assert.equal(other.layers.mask, 0);
  setFrameCostAblation(null);
  assert.equal(other.layers.mask, 5);
});

test('CPU samples assign one draw stage per stack and exclude work outside the draw', () => {
  const row = (id, functionName, children = []) => ({ id, callFrame: { functionName }, children });
  const stages = summarizeDrawCpuStages({
    nodes: [row(1, 'frame', [2, 10]), row(2, 'drawPreparedFrame', [3, 4, 7, 9]), row(3, 'projectObject'),
      row(4, 'unreadyDrawGuard', [5, 6]), row(5, 'setProgram'), row(6, 'drawElements'),
      row(7, 'renderCompositePass', [8]), row(8, 'drawArrays'), row(9, 'renderShadowCasters'), row(10, 'otherWork')],
    samples: [3, 4, 5, 6, 8, 9, 10], timeDeltas: Array(7).fill(1000),
  });
  assert.deepEqual(Object.values(stages).map(stage => stage.samples), [1, 1, 1, 1, 1, 1, 0]);
  assert.equal(stages.postPasses.ms, 1);
});
