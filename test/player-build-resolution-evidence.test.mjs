import assert from 'node:assert/strict';
import test from 'node:test';
import { PNG } from 'pngjs';
import { playerBuildViewport, readPlayerBuildOpening, readPlayerBuildResolution, readPngDimensions, waitForPlayerBuildFlightDom } from '../scripts/lib/playerBuildResolutionEvidence.mjs';
import { stageLoadSession } from '../src/core/loadSession.js';
import { getLoadSession } from '../src/core/loadSession.js';

test('a player release reads the actual flight adapter without claiming the title canvas', t => {
  let reads = 0;
  let name = 'ANGLE (Intel, Intel Graphics Direct3D11)';
  const canvas = {
    getBoundingClientRect: () => ({}),
    getContext(kind) {
      reads++;
      assert.equal(kind, 'webgl2');
      return {
        getExtension: () => ({ UNMASKED_RENDERER_WEBGL: 1 }),
        getParameter: key => key === 1 ? name : null,
      };
    },
  };
  stubPage(t, canvas, undefined);
  assert.equal(readPlayerBuildResolution().gpu, null);
  assert.equal(reads, 0);
  assert.deepEqual(readPlayerBuildResolution(true).gpu, { renderer: name, software: false, tier: null });
  name = 'ANGLE (Microsoft Basic Render Driver Direct3D11)';
  assert.equal(readPlayerBuildResolution(true).gpu.software, true);
  name = null;
  assert.equal(readPlayerBuildResolution(true).gpu, null);
});

function stubPage(t, canvas, source) {
  const previous = { window: globalThis.window, document: globalThis.document };
  const marks = [];
  globalThis.window = { innerWidth: 1_280, innerHeight: 720, devicePixelRatio: 1.25,
    performance: {
      now: () => 42, timeOrigin: 1_000,
      mark(name, { startTime = this.now() } = {}) { marks.push({ name, startTime, entryType: 'mark' }); },
      getEntriesByName(name, type) { return marks.filter(mark => mark.name === name && mark.entryType === type); },
    }, SF: source };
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

test('source opening evidence keeps the browser phase boundaries and the slow cook steps', (t) => {
  const openingFirstPicturePhase = { stage: 'residency', startedAt: 64_300, budgetMs: 20_000, ms: 1, outcome: 'resolved' };
  const exactResidency = { step: 'exact.residency', ms: 1, t: 64_101, outcome: 'resolved' };
  const slow = { step: 'wait.prepareOpeningGpuResources', ms: 64_000, t: 64_002, outcome: 'resolved' };
  const steps = Array.from({ length: 24 }, (_, n) => ({ step: `exact.phase-${n}`, ms: 10 + n, t: 64_020 + n }));
  const openingCookLedger = [{ step: 'begin', ms: 0, t: 0, kind: 'adventure', startedAt: 200 }, slow,
    { step: 'lane', ms: 90_000, t: 64_012 }, ...steps, exactResidency];
  const validation = { ok: false, reason: 'opening-admission-pending', pendingAdmissionHandles: 1, refusedFrames: 12 };
  const veilPreroll = { smoothRun: 4, waitedMs: 52 };
  const stagedRender = stageLoadSession({
    'census.cookLedger': openingCookLedger, 'picture.phase': openingFirstPicturePhase, 'picture.firstDrawSubmittedAt': 64_601,
    'paint.firstPlayableFrameAt': 64_607, 'picture.preSubmitValidation': validation,
  });
  Object.assign(getLoadSession(stagedRender).veil, {
    shownAt: 162, liftAt: 64_690, liftCost: { at: 64_890 }, liftReason: 'first-draw', preroll: veilPreroll,
  });
  stubPage(t, null, { state: { render: stagedRender } });
  window.performance.now = () => 64_901;
  window.__SF_BOOT_TIMELINE__ = { marks: [
    { name: 'flight-entered', t: 115 }, { name: 'first-flight-frame', t: 145 },
    { name: 'flight-entered', t: 64_501 }, { name: 'first-flight-frame', t: 64_590 },
  ] };
  const renderScript = { sourceURL: 'src/render/renderer.js', duration: 60 };
  window.SF.state.frameTruth = { timeline: [
    { kind: 'longtask', startMs: 63_000, durationMs: 1_500 },
    { kind: 'long-animation-frame', startMs: 64_570, durationMs: 80, scripts: [renderScript] },
    { kind: 'longtask', startMs: 64_650, durationMs: 50 },
    ...Array.from({ length: 7 }, (_, n) => ({ kind: 'longtask', startMs: 64_600 + n, durationMs: 30 - n })),
    { kind: 'longtask', startMs: 64_691, durationMs: 100 },
  ] };
  const beforeLaunch = { atMs: 160, timeOriginMs: 1_000 };
  const domReadyMark = 'spaceface:player-build:ADVENTURE:dom-ready';
  const withoutDomMark = readPlayerBuildOpening({ beforeLaunch, domReadyMark });
  assert.equal(withoutDomMark.browserTiming.flightDomReadyAtMs, null);
  assert.equal(withoutDomMark.browserTiming.firstDrawSubmittedAtMs, 64_601);
  assert.deepEqual(withoutDomMark.openingFirstPicturePhase, openingFirstPicturePhase);
  assert.equal(Object.hasOwn(withoutDomMark, 'openingLongWork'), false);

  window.performance.mark(domReadyMark, { startTime: 64_895 });
  const evidence = readPlayerBuildOpening({ beforeLaunch, domReadyMark, includeLongWork: true });
  assert.equal(evidence.openingCookLedger.length, 20);
  assert.equal(evidence.openingCookLedger[0].step, 'begin');
  assert.deepEqual(evidence.openingCookLedger[1], slow);
  assert.deepEqual(evidence.openingCookLedger.at(-1), exactResidency);
  assert.equal(evidence.openingCookLedger.some(row => row.step === 'lane'), false);
  assert.deepEqual(evidence.openingFirstPicturePhase, openingFirstPicturePhase);
  assert.deepEqual(evidence.browserTiming, {
    timeOriginMs: 1_000, observedAtMs: 64_901, beforeLaunchAtMs: 160,
    openingCookStartedAtMs: 200, flightEnteredAtMs: 64_501, firstFlightFrameAtMs: 64_590, firstDrawSubmittedAtMs: 64_601,
    firstPlayableFrameAtMs: 64_607, veilShownAtMs: 162, veilLiftAtMs: 64_690,
    veilHideStartedAtMs: 64_890, flightDomReadyAtMs: 64_895,
  });
  assert.equal(evidence.veilLiftReason, 'first-draw');
  assert.deepEqual(evidence.veilPreroll, veilPreroll);
  assert.deepEqual(evidence.openingSubmissionPreSubmitValidation, validation);
  assert.equal(evidence.openingLongWork.length, 5);
  assert.deepEqual(evidence.openingLongWork.slice(0, 2), [
    { kind: 'long-animation-frame', startMs: 64_570, durationMs: 80, overlapMs: 60, scripts: [renderScript] },
    { kind: 'longtask', startMs: 64_650, durationMs: 50, overlapMs: 40, scripts: [] },
  ]);
});

test('source Adventure opening drops inherited Swarm timing while keeping the current reveal', (t) => {
  const render = stageLoadSession({
    'census.cookLedger': [{ step: 'begin', startedAt: 100 }, { step: 'exact.residency', t: 15 }],
    'picture.phase': { stage: 'residency', startedAt: 110, ms: 5 },
    'picture.firstDrawSubmittedAt': 140, 'paint.firstPlayableFrameAt': 155,
    'picture.preSubmitValidation': { ok: false, reason: 'opening-admission-pending' },
  });
  Object.assign(getLoadSession(render).veil, { shownAt: 200, liftAt: 240, liftReason: 'first-draw' });
  stubPage(t, null, { state: { render } });
  window.performance.now = () => 500;
  window.__SF_BOOT_TIMELINE__ = { marks: [
    { name: 'flight-entered', t: 135 }, { name: 'opening-paint-armed', t: 140 }, { name: 'first-flight-frame', t: 150 },
    { name: 'first-flight-frame', t: 205 }, { name: 'flight-entered', t: 225 },
  ] };
  const beforeLaunch = { atMs: 190, timeOriginMs: 1_000 };
  const domReadyMark = 'spaceface:player-build:ADVENTURE:dom-ready';
  const priorDomMark = 'spaceface:player-build:SWARM:dom-ready';
  window.performance.mark(domReadyMark, { startTime: 450 });
  window.performance.mark(priorDomMark, { startTime: 170 });
  const evidence = readPlayerBuildOpening({ beforeLaunch, domReadyMark });
  assert.equal(evidence.openingCookLedger, null);
  assert.equal(evidence.openingFirstPicturePhase, null);
  assert.equal(evidence.openingSubmissionPreSubmitValidation, null);
  assert.equal(evidence.browserTiming.firstDrawSubmittedAtMs, null);
  assert.equal(evidence.browserTiming.firstPlayableFrameAtMs, null);
  assert.equal(evidence.browserTiming.flightEnteredAtMs, 225);
  assert.equal(evidence.browserTiming.firstFlightFrameAtMs, null, 'an earlier draw cannot witness this flight entry');
  assert.equal(evidence.browserTiming.veilLiftAtMs, 240);
  assert.equal(evidence.browserTiming.flightDomReadyAtMs, 450);
  assert.equal(readPlayerBuildOpening({ beforeLaunch, domReadyMark: priorDomMark }).browserTiming.flightDomReadyAtMs, null);

  const paintArmed = { name: 'opening-paint-armed', t: 230 };
  const paintRelease = { name: 'opening-paint-release', t: 242, detail: 'flight' };
  window.__SF_BOOT_TIMELINE__.marks.push(paintArmed, { name: 'first-flight-frame', t: 235 }, paintRelease);
  const withDraw = readPlayerBuildOpening({ beforeLaunch, domReadyMark });
  assert.equal(withDraw.browserTiming.firstFlightFrameAtMs, 235);
  assert.deepEqual(withDraw.openingPaintMarks, [paintArmed, paintRelease]);
  assert.equal(withDraw.browserTiming.firstDrawSubmittedAtMs, null, 'accepted world submission is independent of strict validation');

  const afterNavigation = readPlayerBuildOpening({ beforeLaunch: { atMs: 10, timeOriginMs: 999 }, domReadyMark });
  assert.equal(afterNavigation.openingCookLedger, null);
  assert.equal(afterNavigation.browserTiming.beforeLaunchAtMs, null);
  assert.equal(afterNavigation.browserTiming.firstFlightFrameAtMs, null);
  assert.equal(afterNavigation.openingPaintMarks, null);
  assert.equal(afterNavigation.browserTiming.veilLiftAtMs, null);
  assert.equal(afterNavigation.browserTiming.flightDomReadyAtMs, 450);
});

test('Again keeps fresh pre-flight stage and gate marks on the click clock', t => {
  stubPage(t, null, { state: { render: {} } });
  window.performance.now = () => 500;
  const beforeLaunch = { atMs: 200, timeOriginMs: 1_000 };
  const preparing = { name: 'stage:preparing-run', t: 200, detail: 'Preparing flight systems' };
  const library = { name: 'stage:authored-library', t: 390 };
  const libraryDone = { name: 'gate:authored-library', t: 424, detail: '18ms' };
  const entering = { name: 'stage:entering-flight', t: 460 };
  const flight = { name: 'flight-entered', t: 460 };
  const afterEntry = { name: 'gate:physics-authority', t: 460 };
  const marks = [
    { name: 'stage:preparing-run', t: 12 }, { name: 'gate:gpu-resources', t: 125 },
    { name: 'flight-entered', t: 140 }, { name: 'new-game-pressed', t: 200 },
    preparing, library, libraryDone, entering, flight, afterEntry,
  ];
  window.__SF_BOOT_TIMELINE__ = { marks };
  assert.deepEqual(readPlayerBuildOpening({ beforeLaunch }).openingStageMarks,
    [preparing, library, libraryDone, entering]);
  assert.equal(readPlayerBuildOpening({ beforeLaunch: { ...beforeLaunch, timeOriginMs: 999 } }).openingStageMarks, null);

  const retries = Array.from({ length: 24 }, (_, index) => ({ name: 'stage:authored-visuals', t: 430 + index }));
  marks.splice(marks.indexOf(entering), 0, ...retries);
  const bounded = readPlayerBuildOpening({ beforeLaunch }).openingStageMarks;
  assert.equal(bounded.length, 24);
  assert.deepEqual(bounded[0], preparing);
});

test('a capture error reports the renderer admission blocker before flight entry', t => {
  const openingPlanCaptureFailure = {
    reason: 'incomplete-plan',
    uncoveredProgramLeaf: { leafName: 'SF_FloorShadow_ship', reason: 'missing-opening-program-key' },
  };
  stubPage(t, null, { state: { render: stageLoadSession({
    'picture.phase': { stage: 'capture', startedAt: 300, outcome: 'error' },
    openingPlanCaptureFailure,
  }) } });
  const beforeLaunch = { atMs: 240, timeOriginMs: 1_000 };
  const evidence = readPlayerBuildOpening({ beforeLaunch });
  assert.equal(evidence.browserTiming.flightEnteredAtMs, null);
  assert.deepEqual(evidence.openingPlanCaptureFailure, openingPlanCaptureFailure);
  assert.equal(readPlayerBuildOpening({ beforeLaunch: { ...beforeLaunch, atMs: 350 } }).openingPlanCaptureFailure, null);
});

test('the DOM predicate records only the first source reveal and leaves lean flight readiness passive', (t) => {
  stubPage(t, null);
  let loadingHidden = false;
  let failurePane = null;
  const hud = { getAttribute: () => 'false' };
  const screens = { getAttribute: () => 'true', style: { display: 'none' } };
  const canvas = { getBoundingClientRect: () => ({ width: 1280, height: 720 }), style: { visibility: 'visible' } };
  const loading = { classList: { contains: name => name === 'hidden' && loadingHidden },
    style: { display: 'block' }, querySelector: () => failurePane };
  const byId = { hud, screens, 'gl-canvas': canvas, 'boot-overlay': loading };
  document.getElementById = id => byId[id];
  window.getComputedStyle = element => element.style;

  const name = 'spaceface:player-build:SWARM:dom-ready';
  const attempts = () => window.performance.getEntriesByName(name, 'mark');
  assert.equal(waitForPlayerBuildFlightDom(name), false);
  assert.equal(attempts().length, 0);
  const attributes = { 'data-startup-code': 'RENDER_PIPELINES', 'data-startup-stage': 'render-pipelines',
    'data-startup-diagnostic': 'upgrades\n is not defined',
    'data-startup-bytes-used': '402653184', 'data-startup-bytes-requested': '67108864',
    'data-startup-bytes-limit': '402653184', 'data-gpu-tier': 'software',
    'data-gpu-renderer': 'SwiftShader', 'data-quality-preset': 'low' };
  failurePane = { getAttribute: key => attributes[key] ?? null };
  assert.deepEqual(waitForPlayerBuildFlightDom(name), { startupFailure: {
    code: 'RENDER_PIPELINES', stage: 'render-pipelines', message: 'upgrades is not defined',
    bytesUsed: 402653184, bytesRequested: 67108864, bytesLimit: 402653184,
    gpuTier: 'software', gpuRenderer: 'SwiftShader', qualityPreset: 'low',
  } });
  assert.equal(attempts().length, 0, 'a terminal load never records a playable frame');
  failurePane = null;
  assert.equal(waitForPlayerBuildFlightDom(name), false, 'an active retry keeps waiting');
  loadingHidden = true;
  screens.style.display = 'block';
  screens.querySelector = selector => selector.includes('crucibleDraft')
    ? { getClientRects: () => [1], style: { visibility: 'visible' } } : null;
  assert.deepEqual(waitForPlayerBuildFlightDom({ allowArmory: true, mark: name }), { openingArmory: true });
  assert.equal(waitForPlayerBuildFlightDom(name), false);
  assert.equal(attempts().length, 0, 'equipment selection is not a ready flight');
  screens.style.display = 'none';
  assert.equal(waitForPlayerBuildFlightDom(null), true);
  assert.equal(attempts().length, 0);
  assert.equal(waitForPlayerBuildFlightDom(name), true);
  window.performance.now = () => 54;
  assert.equal(waitForPlayerBuildFlightDom(name), true);
  assert.deepEqual(attempts().map(mark => mark.startTime), [42]);
  assert.equal(readPlayerBuildOpening({ domReadyMark: name }).browserTiming.flightDomReadyAtMs, 42);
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
