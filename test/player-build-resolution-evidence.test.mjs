import assert from 'node:assert/strict';
import test from 'node:test';
import { PNG } from 'pngjs';
import { playerBuildViewport, readPlayerBuildOpening, readPlayerBuildResolution, readPngDimensions } from '../scripts/lib/playerBuildResolutionEvidence.mjs';

function stubPage(t, canvas, source) {
  const previous = { window: globalThis.window, document: globalThis.document };
  globalThis.window = { innerWidth: 1_280, innerHeight: 720, devicePixelRatio: 1.25,
    performance: { now: () => 42 }, SF: source };
  globalThis.document = { getElementById: (id) => id === 'gl-canvas' ? canvas : null };
  t.after(() => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete globalThis[key];
      else globalThis[key] = value;
    }
  });
}

test('short evidence defaults to 720p with an explicit smaller smoke option', () => {
  assert.deepEqual(playerBuildViewport({ routeOnly: true }), { width: 1280, height: 720 });
  assert.deepEqual(playerBuildViewport({ routeOnly: true, smallViewport: true }), { width: 1024, height: 576 });
  assert.deepEqual(playerBuildViewport({ routeOnly: false }), { width: 1536, height: 864 });
  assert.throws(() => playerBuildViewport({ routeOnly: false, smallViewport: true }), /requires --route-only/);
});

test('source evidence separates displayed resolution, drawing buffer, and the actual world raster', (t) => {
  const canvas = { width: 1280, height: 720, getBoundingClientRect: () => ({ width: 1280, height: 720 }) };
  const gpu = { tier: 'software', renderer: 'SwiftShader', software: true };
  const video = Object.freeze({ resolution: 720, renderScale: 1, pixelRatioCap: 1.5 });
  let lastDraw = { path: 'bloom', width: 832, height: 468 };
  const render = Object.freeze({ gpu, dynResScale: 0.75, renderScaleOverride: 0.65,
    readWorldRaster: () => lastDraw,
    renderer: { domElement: canvas, getContext: () => ({ drawingBufferWidth: 1264, drawingBufferHeight: 704 }) } });
  const post = { sceneTargetWidth: 1152, sceneTargetHeight: 648, activePath: 'straight', effectiveSceneScale: 1 };
  let fallbackCalls = 0;
  stubPage(t, canvas, { state: { render, settings: { video } }, registry: new Map([
    ['render', { _getPostDiagnostics() { fallbackCalls++; return post; } }],
  ]) });
  const report = readPlayerBuildResolution();
  assert.deepEqual(report.viewportCss, { width: 1280, height: 720 });
  assert.deepEqual(report.canvasCss, { width: 1280, height: 720 });
  assert.deepEqual(report.canvasBacking, { width: 1280, height: 720 });
  assert.deepEqual(report.webglDrawingBuffer, { width: 1264, height: 704 });
  assert.deepEqual(report.worldRaster, { width: 832, height: 468 });
  assert.equal(report.activePath, 'bloom');
  assert.equal(report.resolutionSetting, 720);
  assert.equal(report.devicePixelRatio, 1.25);
  assert.equal(report.renderScaleOverride, 0.65);
  assert.equal(report.debugSubRectScale, 0.75);
  assert.deepEqual(report.gpu, gpu);
  assert.equal(fallbackCalls, 0);

  lastDraw = null;
  assert.equal(readPlayerBuildResolution().worldRaster, null, 'a current reader can report no completed draw');
  assert.equal(fallbackCalls, 0);
  window.SF.state.render = { ...render, readWorldRaster: undefined };
  assert.deepEqual(readPlayerBuildResolution().worldRaster, { width: 1152, height: 648 });
  assert.equal(fallbackCalls, 1);
});

test('source opening evidence retains slow cook steps and the completed first-picture phase', (t) => {
  const openingFirstPicturePhase = { stage: 'admission', startedAt: 612, budgetMs: 20_000, ms: 517, outcome: 'resolved' };
  const slow = { step: 'wait.prepareOpeningGpuResources', ms: 64_000, t: 64_002, outcome: 'resolved' };
  const steps = Array.from({ length: 24 }, (_, n) => ({ step: `exact.phase-${n}`, ms: 10 + n, t: 64_020 + n }));
  const openingCookLedger = [{ step: 'begin', ms: 0, t: 0, kind: 'adventure' }, slow,
    { step: 'lane', ms: 90_000, t: 64_012 }, ...steps];
  stubPage(t, null, { state: { render: { openingCookLedger, openingFirstPicturePhase } } });
  const evidence = readPlayerBuildOpening();
  assert.equal(evidence.openingCookLedger.length, 20);
  assert.equal(evidence.openingCookLedger[0].step, 'begin');
  assert.deepEqual(evidence.openingCookLedger[1], slow);
  assert.equal(evidence.openingCookLedger.some(row => row.step === 'lane'), false);
  assert.deepEqual(evidence.openingFirstPicturePhase, openingFirstPicturePhase);
});

test('lean evidence reports the existing canvas and PNG dimensions without opening a context', (t) => {
  const canvas = { width: 1024, height: 576, getBoundingClientRect: () => ({ width: 1280, height: 720 }),
    getContext() { throw new Error('the probe must not create a WebGL context'); } };
  stubPage(t, canvas);
  const report = readPlayerBuildResolution();
  assert.deepEqual(report.canvasBacking, { width: 1024, height: 576 });
  assert.deepEqual(report.canvasCss, { width: 1280, height: 720 });
  assert.equal(report.resolutionSetting, null);
  assert.equal(report.worldRaster, null);
  assert.equal(report.webglDrawingBuffer, null);
  assert.equal(report.gpu, null);

  const png = PNG.sync.write(new PNG({ width: 33, height: 16 }));
  assert.deepEqual(readPngDimensions(png), { width: 33, height: 16 });
  assert.equal(readPngDimensions(Buffer.alloc(24)), null);
});
