import assert from 'node:assert/strict';
import { pumpUiFrame, uiFrameClockBusy } from '../src/ui/uiFrameClock.js';
import { getLoadSession, replaceLoadSession } from '../src/core/loadSession.js';
import { runRenderUpdatePhase } from '../src/core/renderUpdatePhase.js';
import { releaseOpeningMeshDefer, render as renderer, runWebGlContextRestoreRebuild } from '../src/render/renderer.js';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { beginBootWork, reportBootWork } from '../src/core/bootWork.js';
import { installGameStartRecovery } from '../src/core/gameStartRecovery.js';
import { createRunTransitionGuard } from '../src/core/runTransitionGuard.js';
import { installWorkerContinueTransition } from '../src/runtime/workerContinueTransition.js';
import { save } from '../src/save/saveSystem.js';
import { softwareRendererEmergencyProfile } from '../src/core/videoSettingsDefaults.js';
import { createLoadingPresenter, installLoadingReadiness } from '../src/ui/loadingPresenter.js';
import * as pipelineReadinessModule from '../src/render/pipelineReadiness.js';
import {
  classifyRenderCapabilityProfile,
  shouldAwaitOpeningGpuCook,
  shouldEagerlyWarmPipelines,
} from '../src/render/renderCapabilityProfile.js';
import { OPENING_LOAD_LIMITS, openingLoadPolicy } from '../src/render/openingLoadPolicy.js';

// The title chunk imports no render code, so the game runtime hands the presenter its readiness module.
installLoadingReadiness(pipelineReadinessModule);
import { PREROLL_SMOOTH_FRAMES } from '../src/ui/veilPreroll.js';
import { LOOP_FIXED_DT, startLoop } from '../src/core/loop.js';

function privateFrame() { throw new Error('loading must use the host clock'); }

test('loading presenter replaces a frozen route with stage progress and keeps it covered without a picture verdict', () => {
  const bus = createBus();
  const overlay = fakeElement();
  const label = fakeElement();
  const detail = fakeElement();
  const progress = fakeElement();
  const document = {
    getElementById(id) { return id === 'boot-overlay' ? overlay : null; },
    querySelector(selector) {
      return new Map([
        ['[data-loading-label]', label],
        ['[data-loading-detail]', detail],
        ['[data-loading-progress]', progress],
      ]).get(selector) || null;
    },
  };
  overlay.classList.add('hidden');
  overlay.style.display = 'none';

  const presenter = createLoadingPresenter({ document, bus });
  bus.emit('game:loadingProgress', {
    id: 'authored-visuals',
    progress: 0.5,
    label: 'Building the opening scene',
    detail: 'Loading only assets visible at launch',
  });

  assert.equal(overlay.classList.contains('hidden'), false);
  assert.equal(overlay.style.display, 'flex');
  assert.equal(overlay.attributes.get('aria-busy'), 'true');
  assert.equal(overlay.dataset.loadingStage, 'authored-visuals');
  // doc 20's plain phrase stands; DEMO-LOAD-1 adds the stage's own plain detail so the line
  // tells the player which piece of the phase is running instead of sitting blank.
  assert.equal(label.textContent, 'Setting the stage');
  assert.equal(detail.textContent, 'Loading only assets visible at launch');
  assert.equal(progress.style.transform, 'scaleX(0.5)');

  bus.emit('mode:changed', { mode: 'loading', previousMode: 'menu' });
  assert.equal(label.textContent, 'Setting the stage',
    'the loading mode event must not overwrite a truthful New Game stage with Continue copy');

  bus.emit('mode:changed', { mode: 'flight', previousMode: 'loading' });
  assert.equal(overlay.classList.contains('hidden'), false);
  assert.equal(overlay.attributes.get('aria-busy'), 'true');
  presenter.destroy();
});

test('counted renderer work paints a plain n-of-m detail under the stage label', async () => {
  const bus = createBus();
  const overlay = fakeElement();
  const label = fakeElement();
  const detail = fakeElement();
  const document = {
    getElementById(id) { return id === 'boot-overlay' ? overlay : null; },
    querySelector(selector) {
      return new Map([
        ['[data-loading-label]', label],
        ['[data-loading-detail]', detail],
      ]).get(selector) || null;
    },
  };
  overlay.classList.add('hidden');
  overlay.style.display = 'none';
  const rendererOwner = {};
  const state = { render: rendererOwner, mode: 'loading' };
  const presenter = createLoadingPresenter({ document, bus, state });
  bus.emit('game:loadingProgress', {
    id: 'render-pipelines', progress: 0.78, label: 'Preparing the visuals',
  });
  assert.equal(detail.textContent, '', 'a stage without detail still opens on a clean line');
  const programs = beginBootWork(rendererOwner, 'programs', 40);
  programs.update(12);
  await new Promise((resolve) => setTimeout(resolve, 150));
  assert.equal(detail.textContent, 'Lights warmed — 12 of 40');
  programs.update(40);
  reportBootWork(rendererOwner, { kind: 'cook-step', step: 'wait.prepareLiveSectorBeforeFlight', outcome: 'resolved' });
  await new Promise((resolve) => setTimeout(resolve, 150));
  // FIRST-PICTURE-1: warm-up milestones read as player words, never steps.
  assert.equal(detail.textContent, 'Placing the last pieces');
  presenter.destroy();
});

test('a pass still running across a stage change is counted once (gate24-count-once)', async () => {
  const bus = createBus();
  const overlay = fakeElement();
  const label = fakeElement();
  const detail = fakeElement();
  const document = {
    getElementById(id) { return id === 'boot-overlay' ? overlay : null; },
    querySelector(selector) {
      return new Map([
        ['[data-loading-label]', label],
        ['[data-loading-detail]', detail],
      ]).get(selector) || null;
    },
  };
  overlay.classList.add('hidden');
  overlay.style.display = 'none';
  const rendererOwner = {};
  const state = { render: rendererOwner, mode: 'loading' };
  const presenter = createLoadingPresenter({ document, bus, state });
  bus.emit('game:loadingProgress', {
    id: 'render-pipelines', progress: 0.78, label: 'Preparing the visuals',
  });
  assert.equal(detail.textContent, '', 'a stage without detail still opens on a clean line');
  const programs = beginBootWork(rendererOwner, 'programs', 40);
  programs.update(10);
  await new Promise((resolve) => setTimeout(resolve, 150));
  assert.equal(detail.textContent, 'Lights warmed — 10 of 40');
  // The stage changes while the same pass is still running: it is one pass, counted once.
  bus.emit('game:loadingProgress', { id: 'gpu-resources', progress: 0.92, label: 'Warming the lights' });
  programs.update(30);
  await new Promise((resolve) => setTimeout(resolve, 150));
  assert.equal(detail.textContent, 'Lights warmed — 30 of 40', 'one pass across a stage change is 30 of 40, not 40 of 80');
  presenter.destroy();
});

test('a load with no reason reads the plain launch line, never the restore line', () => {
  const bus = createBus();
  const overlay = fakeElement();
  const label = fakeElement();
  const document = {
    getElementById: () => overlay,
    querySelector: (selector) => selector === '[data-loading-label]' ? label : null,
  };
  createLoadingPresenter({ document, bus });
  bus.emit('mode:changed', { mode: 'loading', previousMode: 'menu' });

  // Rule (loading veil wording): only a Continue reads the restore line; no reason = 'Launching'.
  assert.equal(label.textContent, 'Launching');
  bus.emit('game:load', { slot: 'auto' });
  assert.equal(label.textContent, 'Opening your save');
  assert.equal(overlay.classList.contains('hidden'), false);
});

test('Continue restore errors always release the loading shell', () => {
  const bus = createBus();
  const overlay = fakeElement();
  const document = {
    getElementById: () => overlay,
    querySelector: () => null,
  };
  const presenter = createLoadingPresenter({ document, bus });

  bus.emit('game:loadingProgress', { id: 'restoring-save', progress: 0.1 });
  assert.equal(overlay.classList.contains('hidden'), false);
  assert.equal(overlay.attributes.get('aria-busy'), 'true');

  bus.emit('save:error', { slot: 'auto', message: 'Invalid save' });
  assert.equal(overlay.classList.contains('hidden'), true);
  assert.equal(overlay.attributes.get('aria-busy'), 'false');
  presenter.destroy();
});

test('loading bar eases into each stage and keeps creeping while a stage runs', () => {
  const prevRaf = globalThis.requestAnimationFrame;
  globalThis.requestAnimationFrame = privateFrame;
  try {
    const bus = createBus();
    const overlay = fakeElement();
    const progress = fakeElement();
    const pct = fakeElement();
    const document = {
      getElementById(id) { return id === 'boot-overlay' ? overlay : null; },
      querySelector(selector) {
        return new Map([
          ['[data-loading-progress]', progress],
          ['[data-loading-pct]', pct],
        ]).get(selector) || null;
      },
    };
    overlay.classList.add('hidden');
    overlay.style.display = 'none';

    const presenter = createLoadingPresenter({ document, bus });
    const width = () => 100 * (parseFloat(progress.style.transform?.slice(7)) || 0);
    // Drain one queued frame per pump step, handing the loop a deterministic clock.
    let clock = 0;
    const pump = (frames, stepMs = 16.7) => {
      const seen = [];
      for (let i = 0; i < frames; i++) {
        clock += stepMs;
        pumpUiFrame(clock);
        seen.push(width());
      }
      return seen;
    };

    bus.emit('game:loadingProgress', { id: 'preparing-run', progress: 0.08, label: 'Preparing' });
    assert.equal(width(), 8, 'a fresh session snaps the bar to the first reported step');

    bus.emit('game:loadingProgress', { id: 'authored-library', progress: 0.25 });
    const ramp = pump(4);
    assert.ok(ramp[0] < 12, `the step must ease, not click — first frames still near 8%, got ${ramp[0]}`);
    assert.ok(ramp.every((v, i) => i === 0 || v >= ramp[i - 1]), 'the bar must never regress mid-stage');

    const approach = pump(60); // ~1s — most of the gap closes, creep already opening headroom
    const settled = approach[approach.length - 1];
    assert.ok(settled > 20 && settled < 30, `should be most of the way to 25% + creep, got ${settled}`);

    const creep = pump(180); // ~3s waiting inside the stage — the bar keeps inching forward
    assert.ok(creep[creep.length - 1] > settled, 'a running stage must keep creeping, not park');
    assert.ok(creep[creep.length - 1] <= 31.5, 'creep stays inside a small overhang past the stage');

    bus.emit('game:loadingProgress', { id: 'authored-visuals', progress: 0.5 });
    const next = pump(30);
    assert.ok(next[next.length - 1] > creep[creep.length - 1] + 2,
      'the next stage accelerates off the step again');
    assert.match(pct.textContent, /%$/, 'the pct readout tracks the smoothed value');
    presenter.destroy();
  } finally {
    globalThis.requestAnimationFrame = prevRaf;
  }
});

test('canonical game shell and transition wire the shared staged loading presenter', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  const newGame = readFileSync(new URL('../src/ui/screens/newGame.js', import.meta.url), 'utf8');
  // The title screen owns no CSS (frontend kit); the Continue veil's look lives in styles/ui.css.
  const mainMenu = readFileSync(new URL('../src/ui/screens/mainMenu.js', import.meta.url), 'utf8');
  const uiCss = readFileSync(new URL('../styles/ui.css', import.meta.url), 'utf8');
  const probe = readFileSync(new URL('../scripts/probe-startup-transition.mjs', import.meta.url), 'utf8');

  assert.match(html, /data-loading-label/);
  assert.match(html, /data-loading-detail/);
  assert.match(html, /data-loading-progress/);
  assert.match(main, /createLoadingPresenter\(\{ document, bus, state \}\)/,
    'main wires the presenter with state so the flight handoff can wait for a real presented frame');
  assert.match(main, /reportProgress:\s*\(stage\)\s*=>[\s\S]{0,240}?bus\.emit\('game:loadingProgress'/,
    'the New Game transition must report its stage publishes through game:loadingProgress');
  assert.match(main, /enteringFlight \? nextRunFrame\(wait\) : afterPresent\(wait\)/);
  assert.match(main, /yieldForPresentation,/);
  assert.match(newGame, /createStageHull.*'\.\/stageHull\.js'/,
    'New Game must show the authored starter hull via the shared kit-stage mount');
  assert.doesNotMatch(newGame, /\/evidence\//,
    'packaged New Game must not depend on authoring evidence excluded from the retail bundle');
  assert.doesNotMatch(newGame, /createShipPreviewMount/,
    'New Game must not decode a second full Kestrel in another WebGL context');
  assert.match(mainMenu, /className = 'sf-continue-fade'/,
    'Continue must still raise the location veil');
  assert.match(uiCss, /\.sf-continue-fade\s*\{[^}]*z-index:1900/,
    'Continue location veil must stay below the shared z-index 2000 loading shell');
  assert.doesNotMatch(probe, /fade\.classList\.contains\('open'\)/,
    'Continue proof must capture the visible loader without waiting for an impossible veil gap');
  // Wording-only assertion removed: 'loadingAdmission ... warmScenePipelines' proximity is not a call guard; loading draw refusal is behavioural below.
  // Stale token assertion removed: warmResidentSceneWithShadowPipelines no longer exists; loading draw refusal is behavioural below.
  // Token assertion removed: captureOpeningPipelinePlan is a compatibility hook with no bootless seam; readiness plan ownership is behavioural below.
  // Wording-only assertion removed: loading bypass reason string; loading precompile skip is pinned by branch shape in the software policy test.
  // Stale absence pin removed: compileCurrentPipelines / waitForAuthoredGpuResidency no longer exist; readiness plan ownership is behavioural below.
  // Replaced source pin: loading mode's draw refusal is checked behaviourally via drawPreparedFrame below.
  // Replaced source pin: releaseOpeningMeshDefer behaviour is checked directly in the first-paint test below.
  // Token assertions removed: createOpeningSubmissionPlan / captureOpeningSubmissionPlan wiring; readiness plan ownership is behavioural below.
  // Stale assertion removed: _renderOpeningPostFrame has no callers; loading draw refusal is behavioural below.
  // Wording-only assertion removed: opening-submission-plan-owns-first-picture reason label; loading precompile skip is pinned by branch shape below.
  // Stale absence pin removed: deferredStartupPrecompile / backgroundPipelinePrecompileReady no longer exist and guard no live behaviour.
  // Replaced wording-only assertion: software sector-admission wording; software policy, arrival branch and notice wiring are checked in the software test below.
});

test('loading mode refuses to draw the covered world behind the loading shell', () => {
  let touchedDrawPipeline = false;
  const owner = {
    state: { mode: 'loading', render: {} },
    renderer: null,
    _contextLost: false,
    _orientationResizePending: false,
    _firstPresentGpuReady: true,
    get _environmentVariantAdmissionPending() { touchedDrawPipeline = true; return false; },
    get _dynamicBuffers() { touchedDrawPipeline = true; return { arm() { touchedDrawPipeline = true; return null; } }; },
  };
  assert.equal(renderer.drawPreparedFrame.call(owner), false,
    'the loading path must not render a hidden discovery frame');
  assert.equal(touchedDrawPipeline, false,
    'the loading guard returns before touching the draw pipeline');
});

test('opening readiness owns the exact first-picture plan and never invokes the diagnostic compiler', async () => {
  const calls = [];
  const nativeRenderer = {
    compile() { assert.fail('readiness must not compile the whole installed scene'); },
  };
  const plan = { complete: true, firstPlayablePipelineSet: { complete: true } };
  const state = {
    mode: 'loading',
    contextRestoreSeq: 0,
    world: { currentSectorId: 'helios', enterSerial: 1 },
    render: {
      admissionRunGeneration: 1,
      renderer: nativeRenderer,
      compileCurrentPipelines() { assert.fail('readiness must not invoke compileCurrentPipelines'); },
      waitForAuthoredGpuResidency() { assert.fail('readiness must not wait on moving authored residency'); },
      prepareOpeningFirstPicture: async () => { calls.push('seal'); return true; },
      captureOpeningSubmissionPlan: () => { calls.push('capture-plan'); return plan; },
      drainOpeningSubmissionPlan: async () => { calls.push('drain-plan'); return { ok: true }; },
      prepareOpeningGpuResources: async () => { calls.push('gpu-resources'); return { skipped: false }; },
    },
  };
  assert.equal(await pipelineReadinessModule.waitForOpeningFirstPicture(state), true);
  assert.deepEqual(calls, ['seal', 'capture-plan', 'drain-plan', 'gpu-resources'],
    'readiness seals, captures the exact leaf plan, drains it, then admits GPU resources');
  assert.equal(pipelineReadinessModule.openingFirstPictureIsReady(state), true);
});

test('opening mesh release resumes streaming and requests the reconcile scan', () => {
  const owner = { state: { mode: 'flight', render: {} }, _meshReconcileDirty: false };
  getLoadSession(owner).holds.deferMeshStreaming = true;
  getLoadSession(owner).picture.prepared = true;
  releaseOpeningMeshDefer(owner, 'flight');
  assert.equal(getLoadSession(owner).holds.deferMeshStreaming, false,
    'noncritical sector roots resume once the opening defer releases');
  assert.equal(owner._meshReconcileDirty, true, 'the released defer requests a reconcile scan');
  assert.equal(getLoadSession(owner).picture.prepared, false, 'ordinary prepareFrame classification resumes');
});

test('software renderers use the bounded pipeline policy and publish the emergency notice', () => {
  const profile = softwareRendererEmergencyProfile({ software: true, tier: 'software' });
  assert.ok(profile, 'a software context gets the emergency profile');
  assert.equal(profile.bloomOff, true);
  assert.ok(profile.toastDelayMs > 0);
  assert.match(profile.toast.text, /hardware acceleration appears OFF/i,
    'the emergency toast tells the player how to fix software rendering');
  assert.equal(softwareRendererEmergencyProfile({ software: false, tier: 'software' }), null,
    'the emergency profile keys on gpu.software exactly');

  const khrRenderer = { extensions: { get: name => name === 'KHR_parallel_shader_compile' ? {} : null } };
  assert.equal(shouldAwaitOpeningGpuCook({ gpu: { software: true, tier: 'software' }, renderer: khrRenderer }), false,
    'software contexts never wait on the full opening GPU cook even with parallel compile advertised');
  const policy = openingLoadPolicy({
    shouldAwaitGpuCook: shouldAwaitOpeningGpuCook({ gpu: { software: true, tier: 'software' }, renderer: khrRenderer }),
    mode: 'loading',
  });
  assert.equal(policy.serialLinkRoute, true);
  assert.equal(policy.residencyBudgetMs, OPENING_LOAD_LIMITS.SERIAL_RESIDENCY_BUDGET_MS);
  assert.ok(policy.residencyBudgetMs < OPENING_LOAD_LIMITS.PARALLEL_RESIDENCY_BUDGET_MS,
    'the software residency budget stays bounded below the speculative hardware budget');
  assert.ok(policy.textureBatch.textureBatchCount <= OPENING_LOAD_LIMITS.SERIAL_TEXTURE_BATCH_COUNT);
  assert.ok(policy.geometryBatchDrawables <= OPENING_LOAD_LIMITS.SERIAL_GEOMETRY_BATCH_DRAWABLES);
  const capability = classifyRenderCapabilityProfile({
    renderer: 'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)))',
    vendor: 'Google Inc.',
  });
  assert.equal(capability.acceleration, 'software');
  assert.equal(capability.pipelineWarmup, 'lazy');
  assert.equal(shouldEagerlyWarmPipelines(capability), false,
    'software renderers do not eagerly warm the speculative pipeline set');

  // No bootless seam exposes the renderer's loading/arrival closures, so these narrow source
  // invariants pin the branch choice rather than any comment or reason wording.
  const source = readFileSync(new URL('../src/render/renderer.js', import.meta.url), 'utf8');
  assert.match(source,
    /const pipelinePrecompile = state\.mode === 'loading'\s*\?\s*Promise\.resolve\(\{\s*skipped: true,/,
    'loading sector entry must skip speculative pipeline precompile');
  assert.match(source,
    /const precompile = gpu\.software\s*\?\s*this\._prepareAdventureSector\(rendererGenerationIsActive\)\s*:\s*\(typeof state\.render\.runArrivalMaterialization === 'function'/,
    'software arrivals use the sliced sector admission instead of the speculative live-scene materializer');
  const softwareFallback = source.match(/const softwareEmergency = softwareRendererEmergencyProfile\(gpu\);[\s\S]*?\n    \}/)?.[0] ?? '';
  assert.match(softwareFallback, /bus\.emit\('toast', \{ \.\.\.softwareEmergency\.toast \}\)/,
    'software startup publishes the emergency notice');
  assert.doesNotMatch(softwareFallback, /dynResScale|_applySize\(/,
    'software startup keeps the configured fixed world resolution');
});

test('flight handoff keeps the shell up until the renderer presents past the mode change', () => {
  // The held-canvas bug: mode -> flight used to drop the shell while the canvas still showed the
  // frozen menu-era picture. With a state wired in, the hide must wait for info.render.frame
  // (three's presented-frame counter — info.frame does not exist) to advance.
  const prevRaf = globalThis.requestAnimationFrame;
  globalThis.requestAnimationFrame = privateFrame;
  try {
    const bus = createBus();
    const overlay = fakeElement();
    const document = { getElementById: () => overlay, querySelector: () => null };
    const info = { render: { frame: 10 } };
    const state = { render: { renderer: { info } } };
    const presenter = createLoadingPresenter({ document, bus, state });
    const pump = (frames) => {
      for (let i = 0; i < frames; i++) {
        pumpUiFrame(i * 16.7);
      }
    };

    bus.emit('game:loadingProgress', { id: 'entering-flight', progress: 0.96 });
    assert.equal(overlay.classList.contains('hidden'), false);

    bus.emit('mode:changed', { mode: 'flight', previousMode: 'loading' });
    pump(3);
    assert.equal(overlay.classList.contains('hidden'), false,
      'the mode flag alone must not drop the shell — the canvas still holds the old picture');

    info.render.frame = 11; // the first real flight present
    publishReadyRequirement(state);
    pump(2);
    assert.equal(overlay.classList.contains('hidden'), false,
      'HITCH-HUNT-2 pre-roll: the first presented frames stay behind the veil');
    pump(PREROLL_SMOOTH_FRAMES);
    assert.equal(overlay.classList.contains('hidden'), true,
      'the shell lifts once a run of real frames has been presented under budget');
    presenter.destroy();
  } finally {
    globalThis.requestAnimationFrame = prevRaf;
  }
});

test('a mounted opening Swarm armory releases the veil without a world submission', () => {
  const bus = createBus();
  const overlay = fakeElement();
  const pump = () => pumpUiFrame(16.7);
  const state = {
    mode: 'loading',
    run: { kind: 'survival', ruleset: 'swarm', phase: 'draft', wave: 0 },
    render: trackedRender({ renderer: { info: { render: { frame: 10 } } }, worldSubmittedFrames: 0 }),
  };
  let armory = null;
  const document = {
    defaultView: { requestAnimationFrame: privateFrame },
    getElementById(id) { return id === 'boot-overlay' ? overlay : null; },
    querySelector(selector) { return selector.includes('[data-screen="crucibleDraft"]') ? armory : null; },
  };
  const presenter = createLoadingPresenter({ document, bus, state });
  try {
    bus.emit('game:new', { crucibleLaunch: true });
    bus.emit('game:loadingProgress', { id: 'entering-flight', progress: .96 });
    bus.emit('mode:changed', { mode: 'flight', previousMode: 'loading' });
    pump();
    assert.equal(overlay.classList.contains('hidden'), false, 'stale flight edge cannot bypass loading');

    state.mode = 'flight';
    bus.emit('mode:changed', { mode: 'flight', previousMode: 'loading' });
    pump();
    assert.equal(overlay.classList.contains('hidden'), false, 'wait for the draft modal to mount');
    assert.equal(getLoadSession(state.render).veil.holdsSim, true);

    armory = { getClientRects: () => [{}] };
    pump();
    assert.equal(overlay.classList.contains('hidden'), true);
    assert.equal(getLoadSession(state.render).veil.liftReason, 'opening-armory');
    assert.equal(getLoadSession(state.render).paint.firstPlayableFrameAt, null);
    assert.equal(state.render.worldSubmittedFrames, 0);
    assert.equal(getLoadSession(state.render).veil.holdsSim, false, 'the armory owns the pause once it is revealed');
  } finally {
    presenter.destroy();
  }
});

test('Swarm reviews Equipment under the loading clock and re-covers on accepted Launch', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const bus = createBus();
  const overlay = fakeElement();
  const state = {
    mode: 'loading',
    run: { kind: 'survival', ruleset: 'swarm', phase: 'draft', wave: 0 },
    render: trackedRender({ worldSubmittedFrames: 0 }),
  };
  let armory = null;
  let isCurrent = true;
  const document = {
    getElementById(id) { return id === 'boot-overlay' ? overlay : null; },
    querySelector(selector) { return selector.includes('[data-screen="crucibleDraft"]') ? armory : null; },
  };
  const presenter = createLoadingPresenter({ document, bus, state });
  const opened = [];
  bus.on('ui:pushScreen', ({ id }) => opened.push(id));
  try {
    bus.emit('game:new', { crucibleLaunch: true });
    bus.emit('game:loadingProgress', { id: 'preparing-run', progress: .08 });
    const review = presenter.reviewOpeningArmory({ wave: 0, isCurrent: () => isCurrent });
    assert.deepEqual(opened, ['crucibleDraft']);
    assert.equal(overlay.classList.contains('hidden'), false, 'wait for the real Armory to mount');
    armory = { getClientRects: () => [{}] };
    t.mock.timers.tick(50);
    assert.equal(overlay.classList.contains('hidden'), true);
    assert.equal(state.mode, 'loading');
    assert.equal(getLoadSession(state.render).paint.firstPlayableFrameAt, null);
    assert.equal(overlay.dataset.firstPlayableFrameAt, undefined, 'the Equipment reveal has no flight receipt');
    bus.emit('game:loadingProgress', { id: 'preparing-run', progress: .08 });
    bus.emit('run:draftPickRejected', { wave: 0, reason: 'circuit_choice_owed' });
    bus.emit('run:draftResolved', { wave: 1, reason: 'skipped' });
    assert.equal(overlay.classList.contains('hidden'), true);

    armory = null;
    bus.emit('run:draftResolved', { wave: 0, reason: 'skipped' });
    assert.equal(await review, true);
    assert.equal(overlay.classList.contains('hidden'), false, 'cover the pending world in the Launch receipt');
    assert.equal(overlay.dataset.loadingStage, 'authored-library');
    assert.equal(state.render.worldSubmittedFrames, 0);

    // An old draft cannot clear a replacement launch or leave its startup waiting.
    const cancelled = presenter.reviewOpeningArmory({ wave: 0, isCurrent: () => isCurrent });
    isCurrent = false;
    bus.emit('game:exitToMenu');
    bus.emit('run:draftResolved', { wave: 0, reason: 'skipped' });
    assert.equal(await cancelled, false);
  } finally {
    presenter.destroy();
  }
});

test('flight reveal requires the first world draw even after its pre-roll cap', (t) => {
  // HUD over a black world: a renderer frame is not evidence that the world drew.
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const prevRaf = globalThis.requestAnimationFrame;
  globalThis.requestAnimationFrame = privateFrame;
  try {
    const pump = (frames) => {
      for (let i = 0; i < frames; i++) {
        pumpUiFrame(i * 16.7);
      }
    };
    const run = (restore = null) => {
      const bus = createBus();
      const overlay = fakeElement();
      const document = { getElementById: () => overlay, querySelector: () => null };
      const info = { render: { frame: 10 } };
      const state = { mode: 'loading', render: trackedRender({ renderer: { info }, worldSubmittedFrames: 0 }) };
      const presenter = createLoadingPresenter({ document, bus, state });
      const hiddenReceipts = [];
      if (restore) Object.assign(state.render, { admissionRunGeneration: restore.admission, continueAdmission: restore, worldSubmittedFrames: 1 });
      bus.on('ui:loadingHidden', receipt => hiddenReceipts.push(receipt));
      bus.emit('game:loadingProgress', { id: 'entering-flight', progress: 0.96 });
      state.mode = 'flight';
      bus.emit('mode:changed', { mode: 'flight', previousMode: 'loading' });
      info.render.frame = 11;
      publishReadyRequirement(state);
      pump(3);
      return { overlay, state, presenter, bus, hiddenReceipts };
    };

    const a = run();
    const recovery = [];
    const workerRestart = { clear: () => recovery.push('clear') };
    const failurePresenter = { setReconnecting: (...args) => recovery.push(args) };
    // main.js keeps finishPresentedRecovery private. Mirror its flight gates and subscriptions.
    const finishPresentedRecovery = () => {
      const { state } = a;
      const { veil, requirement } = getLoadSession(state.render);
      if (state.mode === 'flight' && veil.liftReason === 'first-draw' && !veil.opaque && !veil.holdsSim
          && requirement?.matchesKey({ generation: state.render.admissionRunGeneration,
            arrival: state.world?.currentSectorId, contextEpoch: state.contextRestoreSeq })
          && requirement.verdict().kind === 'ready') {
        workerRestart.clear();
        failurePresenter.setReconnecting('worker', false);
      }
    };
    a.bus.on('ui:loadingHidden', finishPresentedRecovery);
    a.bus.on('ui:loadingHoldReleased', finishPresentedRecovery);
    const holds = [];
    a.state.render.onFlightVeilHoldChanged = held => holds.push(held);
    assert.equal(a.overlay.classList.contains('hidden'), false,
      'a presented frame before the first playable paint must keep the veil up');
    assert.equal(a.overlay.dataset.firstPlayableFrameAt, undefined);
    assert.equal(getLoadSession(a.state.render).veil.holdsSim, true, 'the veil holds the sim while it waits');
    getLoadSession(a.state.render).paint.firstPlayableFrameAt = 1234;
    a.bus.emit('game:loadingProgress', { id: 'late-gpu-progress', progress: .9 });
    pump(PREROLL_SMOOTH_FRAMES + 1); // HITCH-HUNT-2: the pre-roll's run of smooth frames
    assert.equal(a.overlay.classList.contains('hidden'), true,
      'stale progress after flight cannot cancel the reveal after the first playable paint lands');
    assert.equal(a.overlay.dataset.firstPlayableFrameAt, '1234');
    assert.equal(getLoadSession(a.state.render).veil.liftReason, 'first-draw');
    assert.equal(getLoadSession(a.state.render).veil.stage ?? undefined, undefined, 'a quick first draw never shows the stage label');
    assert.equal(getLoadSession(a.state.render).veil.holdsSim, true,
      'the sim stays held until a world picture has been submitted after visual reveal');
    assert.deepEqual(a.hiddenReceipts, [{ mode: 'flight' }], 'DOM removal is synchronous');
    assert.equal(getLoadSession(a.state.render).veil.openingSubmitted, false);
    assert.deepEqual(recovery, []);
    t.mock.timers.tick(5000);
    assert.equal(getLoadSession(a.state.render).veil.holdsSim, true, 'elapsed time cannot release the hold');
    a.state.render.renderer.info.render.frame += 1; pump(1);
    assert.equal(getLoadSession(a.state.render).veil.holdsSim, true, 'an unrelated renderer draw cannot release the sim');
    assert.deepEqual(recovery, []);
    a.state.render.worldSubmittedFrames += 1; pump(1);
    assert.deepEqual(holds, [false]);
    assert.deepEqual(recovery, ['clear', ['worker', false]]);
    assert.equal(getLoadSession(a.state.render).veil.holdsSim, false, 'the first uncovered world submit releases the sim');
    assert.equal(a.overlay.style.display, 'none');
    assert.deepEqual(a.hiddenReceipts, [{ mode: 'flight' }]);
    a.presenter.destroy();

    const b = run();
    b.state.render.releaseOpeningPresentationHold = () => {};
    t.mock.timers.tick(2900); pump(1);
    assert.equal(getLoadSession(b.state.render).veil.stage ?? undefined, undefined, 'no stage label inside the short grace');
    t.mock.timers.tick(200); pump(1);
    assert.equal(getLoadSession(b.state.render).veil.stage, 'rendering-sector', 'a long first-draw wait names its stage');
    t.mock.timers.tick(16800); pump(1);
    assert.equal(b.overlay.classList.contains('hidden'), false, 'still waiting: no ceiling lifts the veil');
    t.mock.timers.tick(800); pump(1);
    assert.equal(b.overlay.classList.contains('hidden'), false, 'the veil never lifts on a clock while the first frame is missing');
    assert.equal(getLoadSession(b.state.render).veil.holdsSim, true);
    getLoadSession(b.state.render).paint.firstPlayableFrameAt = 21_000;
    pump(PREROLL_SMOOTH_FRAMES + 1);
    assert.equal(b.overlay.classList.contains('hidden'), true, 'the late world frame lifts the veil after its smooth pre-roll');
    assert.equal(getLoadSession(b.state.render).veil.liftReason, 'first-draw');
    b.presenter.destroy();

    const previous = { admission: 5, submittedFrame: 1, uncoveredFrame: 0 };
    const swapped = run(previous);
    const render = swapped.state.render;
    const changes = [];
    render.onFlightVeilHoldChanged = held => changes.push(held);
    getLoadSession(render).paint.firstPlayableFrameAt = 1;
    pump(PREROLL_SMOOTH_FRAMES + 1);
    assert.equal(swapped.overlay.style.display, 'none');
    const next = render.continueAdmission = {
      admission: render.admissionRunGeneration, submittedFrame: 0, uncoveredFrame: 0,
    };
    pump(1);
    assert.equal(getLoadSession(render).veil.holdsSim, true);
    next.submittedFrame = ++render.worldSubmittedFrames;
    pump(1);
    assert.equal(getLoadSession(render).veil.holdsSim, false);
    assert.deepEqual(changes, [false]);
    assert.equal(next.uncoveredFrame, 2);
    assert.equal(previous.uncoveredFrame, 0);
    swapped.presenter.destroy();

    const c = run();
    getLoadSession(c.state.render).paint.firstPlayableFrameAt = 1;
    pump(PREROLL_SMOOTH_FRAMES + 1); // HITCH-HUNT-2: the pre-roll's run of smooth frames
    assert.ok(uiFrameClockBusy(), 'a release job is outstanding');
    assert.equal(c.overlay.classList.contains('hidden'), true);
    assert.equal(getLoadSession(c.state.render).veil.holdsSim, true);

    // Queue another load while the previous reveal still has a release job pending.
    c.state.mode = 'loading';
    c.bus.emit('mode:changed', { mode: 'loading', previousMode: 'flight' });
    assert.equal(c.overlay.classList.contains('hidden'), false);
    assert.equal(c.overlay.dataset.firstPlayableFrameAt, undefined, 'the next load retires the old receipt');
    assert.equal(getLoadSession(c.state.render).veil.holdsSim, false);
    getLoadSession(c.state.render).paint.firstPlayableFrameAt = null;
    c.state.mode = 'flight';
    c.bus.emit('mode:changed', { mode: 'flight', previousMode: 'loading' });
    c.state.render.renderer.info.render.frame += 1;
    // A submit before the replacement reveal must not release its hold.
    c.state.render.worldSubmittedFrames += 1;
    pump(1);
    assert.equal(getLoadSession(c.state.render).veil.holdsSim, true, 'the old release was cancelled');
    // The replacement launch publishes its own requirement (the first reveal cancelled its own).
    publishReadyRequirement(c.state);
    getLoadSession(c.state.render).paint.firstPlayableFrameAt = 2;
    pump(PREROLL_SMOOTH_FRAMES + 1);
    assert.equal(c.overlay.dataset.firstPlayableFrameAt, '2');
    assert.equal(getLoadSession(c.state.render).veil.holdsSim, true);
    c.state.render.worldSubmittedFrames += 1;
    // Only the replacement release may respond to this submit.
    assert.equal(getLoadSession(c.state.render).veil.holdsSim, true, 'the old reveal cannot release the replacement');
    pump(1);
    assert.equal(getLoadSession(c.state.render).veil.holdsSim, false);
    t.mock.timers.tick(600);
    assert.deepEqual(c.hiddenReceipts, [{ mode: 'flight' }, { mode: 'flight' }], 'each actual lift reports once');
    c.presenter.destroy();

    // A generation change retires the pending poll. A replacement verdict
    // must not spend the previous generation's first draw.
    const d = run();
    d.state.render.admissionRunGeneration = 5;
    publishReadyRequirement(d.state);
    getLoadSession(d.state.render).paint.firstPlayableFrameAt = 1;
    pump(PREROLL_SMOOTH_FRAMES + 1);
    assert.equal(d.overlay.classList.contains('hidden'), false);
    assert.deepEqual(d.hiddenReceipts, []);
    d.presenter.destroy();
  } finally {
    globalThis.requestAnimationFrame = prevRaf;
  }
});

test('the exact Adventure opening paint receipt does not require a later renderer frame', () => {
  const prevRaf = globalThis.requestAnimationFrame;
  globalThis.requestAnimationFrame = privateFrame;
  try {
    const bus = createBus();
    const overlay = fakeElement();
    const document = { getElementById: () => overlay, querySelector: () => null };
    const info = { render: { frame: 10 } };
    const state = { mode: 'loading', render: trackedRender({ renderer: { info }, worldSubmittedFrames: 0 }) };
    const presenter = createLoadingPresenter({ document, bus, state });
    bus.emit('game:new', { name: 'Pilot', shipId: 'kestrel' });
    bus.emit('game:loadingProgress', { id: 'entering-flight', progress: 0.96 });
    state.mode = 'flight';
    bus.emit('mode:changed', { mode: 'flight', previousMode: 'loading' });
    getLoadSession(state.render).paint.firstPlayableFrameAt = 100;
    publishReadyRequirement(state);
    for (let i = 0; i < PREROLL_SMOOTH_FRAMES + 1; i++) {
      pumpUiFrame(i * 16.7);
    }
    assert.equal(overlay.classList.contains('hidden'), true,
      'the opening paint receipt is enough even when the mode handoff baselined that same frame');
    presenter.destroy();
  } finally {
    globalThis.requestAnimationFrame = prevRaf;
  }
});

test('Again: the finished arena\'s flight edge, queued ahead of the launch\'s loading edge, keeps the veil up', () => {
  const prevRaf = globalThis.requestAnimationFrame;
  globalThis.requestAnimationFrame = privateFrame;
  const pump = (n) => {
    for (let i = 0; i < n; i++) {
      pumpUiFrame(i * 16.7);
    }
  };
  try {
    const bus = createBus();
    const overlay = fakeElement();
    const document = { getElementById: () => overlay, querySelector: () => null };
    const info = { render: { frame: 10 } };
    // The finished run is still on screen and still presenting frames.
    const state = { mode: 'flight', render: trackedRender({ renderer: { info }, worldSubmittedFrames: 3 }) };
    getLoadSession(state.render).paint.firstPlayableFrameAt = 50;
    const presenter = createLoadingPresenter({ document, bus, state });
    bus.emit('run:ended', {});
    bus.emit('game:new', { crucibleLaunch: true });
    assert.equal(overlay.classList.contains('hidden'), false, 'Again covers the arena on the press');
    // The Run over plate closes and resumes the finished arena: the worker echoes that flight edge
    // before it echoes the launch's loading edge.
    bus.emit('mode:changed', { mode: 'flight' });
    info.render.frame += 4;
    pump(PREROLL_SMOOTH_FRAMES + 4);
    assert.equal(overlay.classList.contains('hidden'), false, 'the finished arena never shows through the launch veil');
    state.mode = 'loading';
    bus.emit('mode:changed', { mode: 'loading' });
    assert.equal(overlay.classList.contains('hidden'), false);
    presenter.destroy();
  } finally {
    globalThis.requestAnimationFrame = prevRaf;
  }
});

test('Adventure and Swarm both require the verdict regardless of gauges', () => {
  const prevRaf = globalThis.requestAnimationFrame;
  globalThis.requestAnimationFrame = privateFrame;
  const pump = (frames) => {
    for (let i = 0; i < frames; i++) {
      pumpUiFrame(i * 16.7);
    }
  };
  const runCase = (kind) => {
    const bus = createBus();
    const overlay = fakeElement();
    const document = { getElementById: () => overlay, querySelector: () => null };
    const info = { render: { frame: 10 } };
    const state = {
      mode: 'loading',
      run: { kind },
      render: trackedRender({
        renderer: { info },
        worldSubmittedFrames: 0,
        pendingPipelineAdmissions: () => 1,
      }),
    };
    const presenter = createLoadingPresenter({ document, bus, state });
    if (kind !== 'survival') bus.emit('game:new', { name: 'Pilot', shipId: 'kestrel' });
    bus.emit('game:loadingProgress', { id: 'entering-flight', progress: 0.96 });
    state.mode = 'flight';
    bus.emit('mode:changed', { mode: 'flight', previousMode: 'loading' });
    info.render.frame = 11;
    getLoadSession(state.render).paint.firstPlayableFrameAt = 100;
    pump(PREROLL_SMOOTH_FRAMES + 1);
    const hidden = overlay.classList.contains('hidden');
    presenter.destroy();
    return hidden;
  };
  try {
    // LOAD-16: neither launch carries a requirement here, so neither lifts — settled or
    // pending admission gauges alike never answer for a launch (the gauge stub below is
    // deliberately left pending to prove the veil ignores it either way). The exact
    // Adventure opening keeps the same pre-roll; only plumbing-published requirements lift.
    assert.equal(runCase('adventure'), false,
      'an exact Adventure opening with no requirement stays covered regardless of gauges');
    assert.equal(runCase('survival'), false,
      'a non-Adventure opening with no requirement stays covered regardless of gauges');
  } finally {
    globalThis.requestAnimationFrame = prevRaf;
  }
});

for (const restoring of [false, true]) test(restoring
  ? 'Continue releases the restored pilot on the full reveal submit even if the next frame stalls'
  : 'Swarm releases the cover only after a successful world submit and reveal', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let time = 0, token = 0;
  const raf = new Map();
  const host = {
    requestAnimationFrame(fn) { raf.set(++token, fn); return token; },
    cancelAnimationFrame(id) { raf.delete(id); },
    performance: { now: () => time },
  };
  const pump = () => {
    time += 1000 / 60;
    const pending = [...raf.values()];
    raf.clear();
    for (const fn of pending) fn(time);
  };
  const bus = createBus();
  const overlay = fakeElement(), label = fakeElement();
  overlay.style.display = 'none';
  const document = { defaultView: host, getElementById: () => overlay,
    querySelector: key => key === '[data-loading-label]' ? label : null };
  const state = { mode: 'menu', simTime: 0, tick: 0, accumulator: 0, timeScale: 0,
    run: restoring ? { kind: 'adventure' } : { kind: 'survival', phase: 'wave', ruleset: 'swarm' }, settings: { video: {} }, ui: {}, input: { actions: {} },
    render: { renderer: { info: { render: { frame: 0 } }, getContext: () => ({ isContextLost: () => false }) },
      worldSubmittedFrames: 0, contextRecovery: { generation: 0, losses: 0 } } };
  const calls = [];
  let refuse = true, afterPaint, failures = 0;
  const pilot = { parent: {}, visible: true, userData: { presentationOccupantGeneration: 3 } };
  const render = {
    state, bus, scene: pilot.parent, renderer: state.render.renderer, _contextRecovery: state.render.contextRecovery,
    _meshes: new Map([[7, pilot]]), cam: { obj: {} }, _dynamicBuffers: { arm: () => null },
    _rendererLifecycle: { setTimeout(fn) { afterPaint = fn; } },
    submitOpeningPicture: renderer.submitOpeningPicture,
    async _admitAdventureFlightStock() {},
    *_publishOpeningFirstPictureSteps() { return true; },
    *_openingFirstPictureUpgradePromisesSteps() { return []; },
    _bakeEnv() {}, _bindPresentedRows() {}, _prepareWorldLighting() {},
    prepareFrame: renderer.prepareFrame,
    _preparePresentedFrame() { calls.push('prepare'); return true; },
    drawPreparedFrame: renderer.drawPreparedFrame,
    _publishFrameExtent: renderer._publishFrameExtent,
    _renderPostRoute() {
      calls.push('draw');
      if (refuse) return false;
      this.renderer.info.render.frame++;
      return true;
    },
  };
  const phase = { state, render, bus, vfx: { update() { calls.push('vfx'); } },
    feel: { frame() { calls.push('feel'); } }, ui: { frame() { calls.push('hud'); } } };
  const registry = {
    get(name) { return name === 'render' ? render : null; },
    renderUpdate(presentationFrame) {
      return runRenderUpdatePhase({ ...phase, presentationFrame });
    },
  };
  const idle = () => ({ steps: 0, shedBacklog: false, shedSteps: 0 });
  const loop = startLoop(state, registry, {
    nowMs: host.performance.now, requestFrame: host.requestAnimationFrame, cancelFrame: host.cancelAnimationFrame,
    simulationRunner: { advance: idle, prepareWithoutAdvance: idle, interpolationAlpha: () => 1,
      consumeLatestCompletedTick() { calls.push('consume'); return 0; } },
  });
  const presenter = createLoadingPresenter({ document, bus, state });
  try {
    if (restoring) bus.emit('game:load', { slot: 'latest' });
    else bus.emit('game:new', { crucibleLaunch: true });
    pump();
    if (restoring) assert.equal(label.textContent, 'Opening your save');
    state.mode = 'loading';
    bus.emit('mode:changed', { previousMode: 'menu', mode: 'loading' });
    const load = replaceLoadSession(render, state, { kind: restoring ? 'restore' : 'launch' });
    const reveals = [];
    bus.on('ui:loadingHidden', () => reveals.push(load.veil.holdsSim));
    bus.on('ui:loadingHoldReleased', () => reveals.push('deferred'));
    load.picture.diagnosticsDeferred = true;
    state.world = { currentSectorId: 'helios', enterSerial: 2 };
    state.render.admissionRunGeneration = 5;
    const restore = state.render.continueAdmission = restoring && {
      admission: 5, submittedFrame: 0, uncoveredFrame: 0, fail: () => { failures++; },
      picture: { admission: 5, sectorId: 'helios', enterSerial: 2, playerId: 7, playerGeneration: 3 },
    };
    await renderer.prepareOpeningFirstPicture.call(render);
    assert.equal(load.picture.prepared, true);
    publishReadyRequirement(state);
    assert.equal(state.render.worldSubmittedFrames, 0);
    assert.equal(runRenderUpdatePhase(phase), false);
    assert.equal(render.prepareFrame(1, 0), false);
    assert.deepEqual(calls, [], 'the covered host performs no mesh or draw work');
    assert.equal(load.veil.openingSubmitted, false);
    state.mode = 'flight';
    bus.emit('mode:changed', { previousMode: 'loading', mode: 'flight' });
    pump();
    assert.equal(overlay.style.display, 'flex');
    assert.equal(load.veil.openingSubmitted, false, 'the refused picture still owes a submit');
    if (restoring) assert.equal(restore.submittedFrame, 0);
    refuse = false;
    pump();
    assert.equal(loop.getDiagnostics().lastFrameError, null);
    assert.equal(load.veil.openingSubmitted, true);
    if (restoring) assert.equal(restore.submittedFrame, 1, 'the first matching draw owns the receipt');
    const interrupted = afterPaint;
    pump();
    assert.equal(state.render.worldSubmittedFrames, 1, 'the pending paint gets no duplicate submission');
    if (restoring) {
      await runWebGlContextRestoreRebuild(render, render._contextRecovery, async () => ({}));
      interrupted();
      pump();
      assert.notEqual(afterPaint, interrupted, 'the restored surface can still request its opening paint');
    }
    afterPaint();
    calls.length = 0;
    // The final smooth callback requests reveal in its shell phase. Its present
    // phase must attempt that very frame, and a refusal must keep the veil up.
    for (let i = 1; i < PREROLL_SMOOTH_FRAMES; i++) pump();
    assert.deepEqual(calls, [], 'no ordinary frames while the submitted canvas settles');
    refuse = true;
    pump();
    assert.ok(calls.includes('draw'), 'the last smooth callback attempted the reveal');
    assert.equal(overlay.classList.contains('hidden'), false, 'a refused reveal retains the cover');
    refuse = false;
    if (restoring) {
      pilot.visible = false;
      pump();
      assert.equal(overlay.classList.contains('hidden'), false, 'a draw without the restored pilot cannot reveal');
      assert.equal(load.veil.holdsSim, true);
      pilot.visible = true;
    }
    calls.length = 0;
    pump();
    assert.deepEqual(calls, ['consume', 'prepare', 'vfx', 'draw', 'feel', 'hud']);
    assert.equal(overlay.classList.contains('hidden'), true);
    assert.equal(overlay.style.display, 'none');
    assert.equal(load.veil.holdsSim, false, 'the matching draw hands off controls in the reveal callback');
    assert.equal(load.requirement.verdict().kind, 'ready');
    t.mock.timers.tick(2000); // The next animation frame arrives after the old reveal timeout.
    assert.equal(failures, 0, 'a slow next draw must not turn a playable Continue into startup failure');
    assert.deepEqual(reveals, [false], 'one synchronous reveal with controls live and no deferred release');
    if (restoring) assert.equal(restore.uncoveredFrame, state.render.worldSubmittedFrames);
    assert.equal(load.veil.holdsSim, false);
    assert.equal(loop.getDiagnostics().frameErrorCount, 0);
  } finally {
    presenter.destroy();
    loop.close();
  }
});

test('the flight veil holds the sim: presentationRunner advances nothing while flightVeilHoldsSim', () => {
  // Behavioural twin of the old source pin: drive the loop facade the player meets and observe
  // which clock call the presentation owner makes. VEIL_WARM_MAX_STEPS keeps its old named bound.
  const VEIL_WARM_MAX_STEPS = 8;
  const createClock = (start = 1000) => {
    let now = start;
    return {
      nowMs: () => now,
      advance(ms) {
        now += ms;
        return now;
      },
    };
  };
  const createRaf = () => {
    let nextId = 1;
    const pending = new Map();
    return {
      requestFrame(callback) {
        const id = nextId++;
        pending.set(id, callback);
        return id;
      },
      cancelFrame(id) {
        pending.delete(id);
      },
      flushOne(now) {
        const entry = pending.entries().next().value;
        assert.ok(entry, 'expected one scheduled frame');
        pending.delete(entry[0]);
        entry[1](now);
      },
    };
  };
  const createFlightState = () => ({
    accumulator: 0,
    timeScale: 1,
    tick: 0,
    simTime: 0,
    mode: 'flight',
    input: { actions: {} },
    settings: { video: {} },
    render: {
      loadSession: { veil: { holdsSim: true }, paint: { firstPlayableFrameAt: 1 } },
    },
  });
  // A recording clock double, not a simulation stub: the case observes WHICH clock call the
  // presentation owner makes on a held frame.
  const createClockDouble = (overrides = {}) => {
    const advances = [];
    let prepares = 0;
    return {
      advances,
      fixedDt: LOOP_FIXED_DT,
      maxSteps: 4,
      advance(dt, scale, cap) {
        advances.push({ dt, scale, cap });
        return { steps: 0, shedBacklog: false, shedSteps: 0, accumulator: 0 };
      },
      prepareWithoutAdvance() {
        prepares += 1;
        return { steps: 0, shedBacklog: false, shedSteps: 0, accumulator: 0 };
      },
      consumeLatestCompletedTick() { return 0; },
      interpolationAlpha() { return 0; },
      setLifecycleGeneration() {},
      setClockActive() {},
      close() { return true; },
      getDiagnostics() { return {}; },
      get prepares() { return prepares; },
      ...overrides,
    };
  };
  const deps = (clock, raf, simulationRunner) => ({
    simulationRunner,
    requestFrame: raf.requestFrame,
    cancelFrame: raf.cancelFrame,
    nowMs: clock.nowMs,
    visibilityTarget: null,
    focusTarget: null,
    lifecyclePort: null,
    inputResumeTarget: null,
  });
  const registry = { renderUpdate() {}, get() { return null; } };

  // Worker lane: the veil pauses the worker clock, so the bounded warm is queued as one explicit
  // single worker step instead of a main-thread advance.
  const workerClock = createClock();
  const workerRaf = createRaf();
  const workerState = createFlightState();
  let workerSteps = 0;
  const clockCalls = [];
  const workerRunner = createClockDouble({
    clockOwner: 'worker-local',
    setClockActive(active, reason) { clockCalls.push({ active, reason }); },
    stepOnce() {
      workerSteps += 1;
      return true;
    },
  });
  const workerController = startLoop(workerState, registry, deps(workerClock, workerRaf, workerRunner));
  try {
    for (let i = 0; i < 20; i++) workerRaf.flushOne(workerClock.advance(16.7));
    assert.equal(workerSteps, VEIL_WARM_MAX_STEPS,
      'held frames queue only the bounded veil-warm steps');
    assert.equal(workerRunner.prepares, 20,
      'every held frame still prepares the presentation boundary');
    assert.equal(workerRunner.advances.length, 0,
      'a held worker-owned clock never takes a main-thread advance');

    workerState.render.loadSession.veil.holdsSim = false;
    workerRunner.clockOwner = 'worker-local';
    workerRaf.flushOne(workerClock.advance(16.7));
    assert.equal(workerSteps, VEIL_WARM_MAX_STEPS,
      'the lifted veil does not queue another warm step');
    assert.equal(workerRunner.advances.length, 0,
      'an ordinary worker-lane frame never advances the sim on the page');
    assert.deepEqual(clockCalls.at(-1), { active: true, reason: 'flight-veil-lift' });
  } finally {
    workerController.close();
  }
});

test('Continue yields its destructive restore until the loading shell can paint', () => {
  const bus = createBus();
  const deferred = [];
  const loads = [];
  const runtime = Object.create(save);
  runtime.load = (slot) => loads.push(slot);
  runtime.init({
    state: { settings: {} },
    bus,
    helpers: {
      deferLoadedGameRestore(start) {
        deferred.push(start);
        return true;
      },
    },
    registry: {},
  });

  bus.emit('game:load', { slot: 'auto' });
  assert.deepEqual(loads, [], 'restore must not monopolize the same frame as the Continue click');
  assert.equal(deferred.length, 1);

  deferred[0]();
  assert.deepEqual(loads, ['auto']);
});

test('a launch covers the door on the press, before the sim answers', () => {
  // HITCH-HUNT-3: the veil used to arrive about 0.8 s after the press, when the worker's reply
  // applied mode:changed — the player watched a frozen button while the run-start events, the ship
  // rebuild and the first loading frame paid on the main thread. The picture goes up on the click.
  const f = fixture('menu');
  f.overlay.classList.add('hidden');
  f.overlay.style.display = 'none';
  const presenter = createLoadingPresenter({ document: f.doc, bus: f.bus, state: f.state });
  try {
    f.bus.emit('game:new', {
      crucibleLaunch: true,
      crucibleSetup: { survivalSetup: { arenaId: 'cryo_drift' }, survivalRuleset: 'swarm' },
    });
    assert.equal(f.overlay.classList.contains('hidden'), false, 'the loading picture is up on the click');
    assert.equal(f.overlay.style.display, 'flex');
    // A fresh Swarm run enters the Foundry; a New Game reads 'Launching'; only Continue reads the save line.
    assert.equal(f.parts['[data-loading-label]'].textContent, 'Entering the Foundry');
    assert.equal(f.overlay.dataset.loadingStage, 'entering-foundry');
    assert.equal(f.overlay.dataset.loadingScene, 'swarm', 'the picture names the place that was pressed');
    assert.equal(getLoadSession(f.state.render).veil.shownSource, 'launch-press');
    assert.ok(Number.isFinite(getLoadSession(f.state.render).veil.shownAt), 'the press is stamped so a soak can time it');

    // Continue rides the same door: the save words are already true on the click.
    f.bus.emit('mode:changed', { mode: 'menu' });
    f.bus.emit('game:load', { slot: 'auto' });
    assert.equal(f.overlay.classList.contains('hidden'), false);
    assert.equal(f.parts['[data-loading-label]'].textContent, 'Opening your save');
  } finally {
    presenter.destroy();
    globalThis.document = f.priorDocument;
  }
});

test('the flight picture is laid out behind the veil, and the lift is timed', (t) => {
  // HITCH-HUNT-3: the HUD and the screens are kept out of the render tree while the shell owns the
  // screen (body.sf-boot-open -> content-visibility:hidden). Dropping that on the lift frame made
  // the first uncovered frame pay their first layout, first paint and animation starts. The
  // pre-roll presents the real flight picture, so the shell says so while it holds it: everything
  // they need is paid under the veil, and the reveal itself is one class change.
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const f = fixture();
  f.doc.defaultView.requestAnimationFrame = privateFrame;
  const pump = (frames = 1) => {
    for (let i = 0; i < frames; i++) {
      pumpUiFrame(i * 16.7);
    }
  };
  getLoadSession(f.state.render).paint.tracked = true;
  Object.assign(f.state.render, {
    renderer: { info: { render: { frame: 10 } } }, worldSubmittedFrames: 0,
  });
  const presenter = createLoadingPresenter({ document: f.doc, bus: f.bus, state: f.state });
  try {
    f.state.mode = 'flight';
    f.bus.emit('mode:changed', { mode: 'flight', previousMode: 'loading' });
    assert.equal(f.overlay.dataset.veilScene, '1',
      'the HUD/screens are laid out under the veil while the pre-roll presents the flight');
    f.state.render.renderer.info.render.frame += 1;
    getLoadSession(f.state.render).paint.firstPlayableFrameAt = 1;
    publishReadyRequirement(f.state);
    pump(PREROLL_SMOOTH_FRAMES + 1);
    assert.equal(f.overlay.classList.contains('hidden'), true, 'the pre-roll still lifts the veil');
    assert.notEqual(f.overlay.dataset.veilScene, '1', 'a lifted veil lets the next launch re-cover them');
    assert.ok(Number.isFinite(getLoadSession(f.state.render).veil.liftAt), 'the true lift instant is stamped');
    assert.ok(Number.isFinite(getLoadSession(f.state.render).veil.liftCost?.hideMs), 'the lift cost is recorded');
    assert.equal(getLoadSession(f.state.render).veil.preroll?.capped, false, 'four smooth frames settle the pre-roll');
  } finally {
    presenter.destroy();
    globalThis.document = f.priorDocument;
  }
});

test('the boot shell mirror honours the pre-roll flag', () => {
  // The contract the two files share: bootEntry mirrors the overlay into body.sf-boot-open, and a
  // held flight picture is presented *under* that overlay, so the HUD belongs in the render tree.
  const bootEntry = readFileSync(new URL('../src/ui/bootEntry.js', import.meta.url), 'utf8');
  assert.match(bootEntry, /overlay\.dataset\?\.veilScene !== '1'/,
    'the pre-roll flag keeps the HUD and the screens out of content-visibility:hidden');
  assert.match(bootEntry, /attributeFilter: \['class', 'data-veil-scene'\]/,
    'the mirror re-syncs when the pre-roll flag changes');
});

// Publish the session's own real requirement and drive it ready (LOAD-16 one surface), so
// these presenter lift tests exercise the live verdict instead of settled gauges. The key
// reads the live generation/arrival/epoch the presenter will check against.
function publishReadyRequirement(state) {
  const render = state.render;
  const key = {
    generation: render.admissionRunGeneration ?? null,
    arrival: state.world?.currentSectorId ?? null,
    contextEpoch: state.contextRestoreSeq ?? null,
  };
  const requirement = getLoadSession(render).beginRequirement({
    ...key, stage: 'openingGpuResidency', units: [{ id: 'leaf:test' }],
  });
  requirement.completeUnit('leaf:test', { contextEpoch: key.contextEpoch });
  requirement.markAttached({ contextEpoch: key.contextEpoch });
  requirement.noteGpuReceipt({ contextEpoch: key.contextEpoch });
  requirement.noteSubmittedFrame({ ...key });
  return requirement;
}

// A render a renderer owns: its session is tracked, so the first-draw stamp is real evidence.
function trackedRender(fields = {}) {
  const render = Object.assign({}, fields);
  getLoadSession(render).paint.tracked = true;
  return render;
}

function fakeElement() {
  const classes = new Set();
  return {
    textContent: '',
    style: {},
    dataset: {},
    attributes: new Map(),
    classList: {
      add(value) { classes.add(value); },
      remove(value) { classes.delete(value); },
      contains(value) { return classes.has(value); },
    },
    setAttribute(name, value) { this.attributes.set(name, String(value)); },
  };
}

class FakeElement {
  constructor(tag = 'div') {
    this.tagName = tag.toUpperCase();
    this.style = {};
    this.dataset = {};
    this.attributes = new Map();
    this.children = [];
    this.listeners = new Map();
    this.parentNode = null;
    this.className = '';
    this._textContent = '';
    this._innerHTML = '';
    this.classList = {
      contains: (name) => this.className.split(/\s+/).includes(name),
      add: (name) => { if (!this.classList.contains(name)) this.className = `${this.className} ${name}`.trim(); },
      remove: (name) => { this.className = this.className.split(/\s+/).filter((part) => part && part !== name).join(' '); },
    };
  }
  set textContent(value) { this._textContent = String(value); }
  get textContent() { return this._textContent + this.children.map((child) => child.textContent).join(''); }
  set innerHTML(value) { this._innerHTML = String(value); }
  get innerHTML() { return this._innerHTML; }
  setAttribute(name, value) { this.attributes.set(name, String(value)); }
  getAttribute(name) { return this.attributes.has(name) ? this.attributes.get(name) : null; }
  removeAttribute(name) { this.attributes.delete(name); }
  appendChild(child) { child.parentNode?.removeChild(child); this.children.push(child); child.parentNode = this; return child; }
  removeChild(child) { this.children = this.children.filter((item) => item !== child); child.parentNode = null; return child; }
  addEventListener(type, fn) { const rows = this.listeners.get(type) || []; rows.push(fn); this.listeners.set(type, rows); }
  dispatch(type) { for (const fn of this.listeners.get(type) || []) fn({ type, target: this }); }
  focus() { this.focused = true; }
  querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
  querySelectorAll(selector) {
    const matches = (node) => selector.startsWith('.')
      ? node.classList.contains(selector.slice(1))
      : selector.startsWith('[') ? node.attributes.has(selector.slice(1, -1))
        : selector === node.tagName.toLowerCase();
    const out = [];
    const visit = (node) => { for (const child of node.children) { if (matches(child)) out.push(child); visit(child); } };
    visit(this);
    return out;
  }
}

class FakeBus {
  constructor() { this.listeners = new Map(); this.events = []; }
  on(name, fn) {
    const rows = this.listeners.get(name) || [];
    rows.push(fn); this.listeners.set(name, rows);
    return () => this.listeners.set(name, rows.filter((row) => row !== fn));
  }
  emit(name, payload = {}) {
    this.events.push({ name, payload });
    for (const fn of [...(this.listeners.get(name) || [])]) fn(payload);
  }
}

function fixture(mode = 'loading') {
  const overlay = new FakeElement();
  overlay.id = 'boot-overlay';
  overlay.style.display = 'flex';
  const lockup = new FakeElement();
  lockup.className = 'boot-lockup';
  overlay.appendChild(lockup);
  const parts = {
    '[data-loading-label]': new FakeElement('span'),
    '[data-loading-detail]': new FakeElement('span'),
    '[data-loading-progress]': new FakeElement('span'),
    '[data-loading-pct]': new FakeElement('span'),
  };
  const doc = {
    defaultView: {},
    getElementById: (id) => id === 'boot-overlay' ? overlay : null,
    querySelector: (selector) => parts[selector] || null,
    createElement: (tag) => new FakeElement(tag),
  };
  const priorDocument = globalThis.document;
  globalThis.document = doc;
  const bus = new FakeBus();
  const state = { mode, render: { admissionRunGeneration: 3 } };
  return { doc, overlay, lockup, parts, bus, state, priorDocument };
}

async function makePresenter(f, stall = {}) {
  const { createLoadingPresenter } = await import('../src/ui/loadingPresenter.js');
  return createLoadingPresenter({ document: f.doc, bus: f.bus, state: f.state, stall });
}

test('only a new Adventure or Swarm picture releases a short, non-interactive launch wave', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const pilot = { name: 'Pilot', shipId: 'ship_kestrel' };
  const swarm = { crucibleLaunch: true, crucibleSetup: { survivalRuleset: 'swarm' } };
  for (const [opts, reduction, expected] of [
    [pilot, '', true], [swarm, '', true], [null, '', false],
    [{ crucibleLaunch: true, crucibleSetup: { survivalRuleset: 'scored' } }, '', false],
    [pilot, 'sf-reduce-motion', false], [swarm, 'sf-reduce-flash', false],
  ]) {
    const f = fixture();
    const { doc, bus, state } = f;
    Object.assign(doc.defaultView, { requestAnimationFrame: privateFrame, innerWidth: 320, innerHeight: 180 });
    doc.documentElement = new FakeElement();
    if (reduction) doc.documentElement.classList.add(reduction);
    doc.body = new FakeElement('body');
    const presenter = await makePresenter(f);
    let drew = false;
    try {
      const info = { render: { frame: 10 } };
      state.render.renderer = { info };
      getLoadSession(state.render).paint.tracked = true;
      bus.emit(opts ? 'game:new' : 'game:load', opts || {});
      bus.emit('game:loadingProgress', { id: 'entering-flight', progress: .96 });
      state.mode = 'flight';
      bus.emit('mode:changed', { mode: 'flight', previousMode: 'loading' });
      const create = doc.createElement;
      doc.createElement = tag => {
        const node = create(tag);
        node.remove = () => node.parentNode?.removeChild(node);
        node.getContext = () => ({
          createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
          putImageData: frame => { drew ||= frame.data.some(Boolean); },
        });
        return node;
      };
      info.render.frame++;
      pumpUiFrame(0);
      assert.equal(doc.body.querySelector('canvas'), null);
      getLoadSession(state.render).paint.firstPlayableFrameAt = 100;
      publishReadyRequirement(state);
      for (let i = 1; i <= PREROLL_SMOOTH_FRAMES + 1; i++) pumpUiFrame(i * 16);
      t.mock.timers.tick(250);
      pumpUiFrame(300);
      pumpUiFrame(450);
      assert.equal(f.overlay.dataset.firstPlayableFrameAt, '100');
      assert.equal(drew, expected, JSON.stringify([opts, reduction]));
      if (expected) assert.match(doc.body.querySelector('canvas').style.cssText, /pointer-events:none/);
      if (opts === swarm) bus.emit('game:exitToMenu');
      else pumpUiFrame(1700);
      assert.equal(doc.body.querySelector('canvas'), null);
    } finally {
      presenter.destroy();
      globalThis.document = f.priorDocument;
    }
  }
});

test('a first world frame that never comes is a stall: no 20 s ceiling, one startup failure after 90 s of no progress', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const f = fixture();
  f.doc.defaultView.requestAnimationFrame = () => 1;
  f.doc.defaultView.cancelAnimationFrame = () => {};
  f.state.render.renderer = { info: { render: { frame: 10 } } };
  getLoadSession(f.state.render).paint.tracked = true;
  getLoadSession(f.state.render).paint.firstPlayableFrameAt = null;
  let stallNow = 0;
  const presenter = await makePresenter(f, { now: () => stallNow });
  const advance = (ms) => { for (let spent = 0; spent < ms; spent += 1000) { stallNow += 1000; t.mock.timers.tick(1000); } };
  try {
    f.bus.emit('game:loadingProgress', { id: 'entering-flight', progress: .96 });
    f.state.mode = 'flight';
    f.bus.emit('mode:changed', { mode: 'flight', previousMode: 'loading' });
    f.state.render.renderer.info.render.frame += 1;
    advance(30_000);
    assert.equal(f.overlay.classList.contains('hidden'), false);
    assert.equal(f.overlay.dataset.startupFailure, undefined, 'the old 20 s first-draw ceiling is gone');
    assert.equal(f.parts['[data-loading-label]'].textContent, 'Rendering the sector');
    advance(70_000);
    assert.equal(f.overlay.classList.contains('hidden'), false);
    assert.equal(f.overlay.dataset.startupFailure, 'LOADING_STALLED');
    assert.match(f.overlay.querySelector('[data-startup-failure]').getAttribute('data-startup-stage-label'), /Rendering the sector/);
    assert.equal(f.bus.events.filter(event => event.name === 'game:startFailed').length, 1);
  } finally {
    presenter.destroy();
    globalThis.document = f.priorDocument;
  }
});

test('a startup failure cancels an uncovered reveal before its world submit', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const f = fixture();
  f.doc.defaultView.requestAnimationFrame = privateFrame;
  const pump = () => pumpUiFrame(0);
  getLoadSession(f.state.render).paint.tracked = true;
  Object.assign(f.state.render, {
    renderer: { info: { render: { frame: 10 } } }, worldSubmittedFrames: 0,
  });
  const presenter = createLoadingPresenter({ document: f.doc, bus: f.bus, state: f.state });
  try {
    f.state.mode = 'flight';
    f.bus.emit('mode:changed', { mode: 'flight', previousMode: 'loading' });
    f.state.render.renderer.info.render.frame += 1;
    getLoadSession(f.state.render).paint.firstPlayableFrameAt = 1;
    publishReadyRequirement(f.state);
    for (let i = 0; i <= PREROLL_SMOOTH_FRAMES; i++) pump(); // HITCH-HUNT-2: the pre-roll's run
    t.mock.timers.tick(200);
    assert.equal(f.overlay.classList.contains('hidden'), true);
    assert.equal(getLoadSession(f.state.render).veil.holdsSim, true);
    assert.equal(f.overlay.dataset.firstPlayableFrameAt, '1');

    f.bus.emit('game:startFailed', { generation: 3, code: 'OPENING_PAINT_DEADLINE' });
    assert.ok(f.overlay.querySelector('[data-startup-failure]'));
    assert.equal(f.overlay.dataset.firstPlayableFrameAt, undefined);
    assert.equal(getLoadSession(f.state.render).veil.holdsSim, false);
    assert.equal(f.overlay.classList.contains('hidden'), false);
    f.state.render.worldSubmittedFrames += 1;
    t.mock.timers.tick(1600);
    pump();
    assert.equal(f.overlay.style.display, 'flex');
    assert.equal(f.bus.events.filter(event => event.name === 'ui:loadingHidden').length, 1, 'only the prior actual lift reported');
  } finally {
    presenter.destroy();
    globalThis.document = f.priorDocument;
  }
});

test('startup failure stays visible through late progress, menu and save-error events with explicit recovery actions', async () => {
  const f = fixture();
  const presenter = await makePresenter(f);
  try {
    presenter.show({ id: 'gpu-resources', progress: .8, label: 'Preparing flight materials' });
    f.state.mode = 'menu';
    f.bus.emit('mode:changed', { mode: 'menu' });
    f.bus.emit('game:startFailed', {
      code: 'GPU_RESIDENCY_UNAVAILABLE', stage: 'gpu-resources', error: '<img src=x onerror=alert(1)>',
    });
    const pane = f.overlay.querySelector('[data-startup-failure]');
    assert.ok(pane);
    assert.equal(f.overlay.getAttribute('aria-busy'), 'false');
    assert.equal(f.overlay.classList.contains('hidden'), false);
    assert.equal(f.lockup.style.display, 'none', 'busy logo and progress copy are removed');
    assert.equal(pane.querySelector('.sf-state__head').textContent, "That launch didn't take.");
    assert.equal(pane.querySelector('.sf-state__fills').textContent, 'Try it again, or go back to the menu.');
    assert.equal(pane.querySelector('.sf-launch-failed__ref').textContent, 'For a report: GPU_RESIDENCY_UNAVAILABLE');
    assert.equal(pane.getAttribute('data-startup-code'), 'GPU_RESIDENCY_UNAVAILABLE');
    assert.equal(pane.getAttribute('data-startup-stage'), 'gpu-resources');
    assert.equal(pane.getAttribute('data-startup-diagnostic'), '<img src=x onerror=alert(1)>');
    assert.equal(pane.querySelectorAll('img').length, 0, 'untrusted error text is never parsed as markup');

    f.bus.emit('game:loadingProgress', { id: 'render-pipelines', generation: 3, progress: .99, label: 'Nearly ready' });
    f.bus.emit('game:loadingProgress', { id: 'stale', generation: 2, progress: .2, label: 'Old launch' });
    f.bus.emit('mode:changed', { mode: 'menu' });
    f.bus.emit('save:error', { reason: 'load_failed', error: 'late duplicate' });
    assert.equal(f.overlay.querySelector('[data-startup-failure]'), pane);
    assert.equal(f.overlay.classList.contains('hidden'), false);

    const buttons = pane.querySelectorAll('button');
    assert.deepEqual(buttons.map((button) => button.textContent), ['Try again', 'Back to menu']);
    buttons[0].dispatch('click');
    assert.equal(f.bus.events.at(-1).name, 'game:retryStart');
    assert.equal(f.overlay.querySelector('[data-startup-failure]'), pane,
      'retry keeps the explanation until the new launch actually begins');
    buttons[1].dispatch('click');
    assert.deepEqual(f.bus.events.filter(e => e.name !== 'ui:loadingHidden').slice(-3).map((event) => event.name),
      ['game:exitToMenu', 'ui:closeAll', 'ui:pushScreen']);
    assert.equal(f.bus.events.at(-1).payload.id, 'mainMenu');
    assert.equal(f.overlay.querySelector('[data-startup-failure]'), null);
    assert.equal(f.overlay.classList.contains('hidden'), true, 'Back is the explicit dismissal action');
  } finally {
    presenter.destroy(); globalThis.document = f.priorDocument;
  }
});

// B5: a failed requirement is RETAINED for the player's choice. Retry reopens
// the same requirement (`retry()` — successful work reused, failed unit
// pending again) and only then replays the launch; Back releases it.
test('Retry reopens the retained failed requirement; Back releases it (B5)', async () => {
  const f = fixture();
  const presenter = await makePresenter(f);
  try {
    presenter.show({ id: 'gpu-resources', progress: .8, label: 'Preparing flight materials' });
    const render = f.state.render;
    const key = {
      generation: render.admissionRunGeneration ?? null,
      arrival: f.state.world?.currentSectorId ?? null,
      contextEpoch: f.state.contextRestoreSeq ?? null,
    };
    const requirement = getLoadSession(render).beginRequirement({
      ...key, stage: 'submission', units: [{ id: 'leaf:a' }, { id: 'leaf:b' }],
    });
    requirement.completeUnit('leaf:a', { contextEpoch: key.contextEpoch });
    // Join through the presenter's next paint, then fail the requirement.
    f.bus.emit('game:loadingProgress', { id: 'gpu-resources', progress: .81, label: 'Preparing flight materials' });
    requirement.failUnit('leaf:b',
      Object.assign(new Error('touch skipped'), { code: 'SF_TOUCH_SKIPPED' }), 'submission');
    const pane = f.overlay.querySelector('[data-startup-failure]');
    assert.ok(pane, 'the failure pane rises from the requirement verdict');
    assert.equal(pane.getAttribute('data-startup-code'), 'SF_TOUCH_SKIPPED');
    assert.equal(requirement.snapshot().cancelled, null, 'the failed requirement is retained, not cancelled');
    assert.equal(requirement.verdict().kind, 'retry');

    const buttons = pane.querySelectorAll('button');
    assert.deepEqual(buttons.map((button) => button.textContent), ['Try again', 'Back to menu']);
    buttons[0].dispatch('click');
    assert.equal(f.bus.events.at(-1).name, 'game:retryStart');
    assert.equal(requirement.verdict().kind, 'pending', 'Retry reopened the same requirement');
    assert.equal(requirement.snapshot().failure, null);
    assert.equal(requirement.progress().completedUnits, 1, 'the successful unit is reused, not redone');
    assert.equal(getLoadSession(render).requirement, requirement, 'still the session requirement');

    buttons[1].dispatch('click');
    // Retry already handed ownership to the replayed launch: the stale pane's
    // Back exits to menu but must not cancel the reopened requirement.
    assert.equal(requirement.snapshot().cancelled, null, 'a reopened requirement is owned by the new launch');
  } finally {
    presenter.destroy(); globalThis.document = f.priorDocument;
  }
});

test('Back on the failure pane explicitly releases the retained requirement (B5)', async () => {
  const f = fixture();
  const presenter = await makePresenter(f);
  try {
    presenter.show({ id: 'gpu-resources', progress: .8, label: 'Preparing flight materials' });
    const render = f.state.render;
    const key = {
      generation: render.admissionRunGeneration ?? null,
      arrival: f.state.world?.currentSectorId ?? null,
      contextEpoch: f.state.contextRestoreSeq ?? null,
    };
    const requirement = getLoadSession(render).beginRequirement({
      ...key, stage: 'submission', units: [{ id: 'leaf:a' }],
    });
    f.bus.emit('game:loadingProgress', { id: 'gpu-resources', progress: .81, label: 'Preparing flight materials' });
    requirement.failUnit('leaf:a', new Error('nope'), 'submission');
    const pane = f.overlay.querySelector('[data-startup-failure]');
    assert.ok(pane);
    assert.equal(requirement.snapshot().cancelled, null, 'retained while the player decides');
    f.state.mode = 'flight'; // A queued facade edge cannot turn a failure into a flight receipt.
    f.bus.emit('mode:changed', { mode: 'flight' });
    assert.equal(f.overlay.querySelector('[data-startup-failure]'), pane);
    pane.querySelectorAll('button')[1].dispatch('click');
    assert.equal(requirement.snapshot().cancelled, 'back');
    assert.equal(requirement.completeUnit('leaf:a', { contextEpoch: null }), false);
    assert.equal(requirement.noteSubmittedFrame(key), false);
    assert.equal(getLoadSession(render).preparedForRun(3, null, null), false);
    assert.equal(f.bus.events.some(e => e.name === 'ui:loadingHidden' && e.payload.mode === 'flight'), false);
  } finally {
    presenter.destroy(); globalThis.document = f.priorDocument;
  }
});

test('only a current new session or matching loading mode clears the failure latch', async () => {
  const f = fixture('menu');
  const presenter = await makePresenter(f);
  try {
    f.bus.emit('game:startFailed', { code: 'GAME_START_FAILED', stage: 'startup', error: 'failed once' });
    const originalPane = f.overlay.querySelector('[data-startup-failure]');
    f.bus.emit('mode:changed', { mode: 'loading' });
    assert.equal(f.overlay.querySelector('[data-startup-failure]'), originalPane,
      'stale mode notifications cannot dismiss a current failure');

    f.state.mode = 'loading';
    f.bus.emit('mode:changed', { mode: 'loading' });
    assert.equal(f.overlay.querySelector('[data-startup-failure]'), null);
    assert.equal(f.overlay.getAttribute('aria-busy'), 'true');
    assert.equal(f.lockup.style.display, '', 'the normal loading shell returns for the new session');

    f.state.mode = 'menu';
    f.bus.emit('game:startFailed', { code: 'GAME_START_FAILED', stage: 'startup', error: 'failed again' });
    assert.ok(f.overlay.querySelector('[data-startup-failure]'));
    f.bus.emit('game:new', { source: 'retry' });
    assert.equal(f.overlay.querySelector('[data-startup-failure]'), null);
    f.bus.emit('game:startFailed', { code: 'GAME_START_FAILED', stage: 'startup', error: 'load failed' });
    assert.ok(f.overlay.querySelector('[data-startup-failure]'));
    f.bus.emit('game:load', { source: 'continue' });
    assert.equal(f.overlay.querySelector('[data-startup-failure]'), null,
      'a new Continue intent also releases the prior failure');
  } finally {
    presenter.destroy(); globalThis.document = f.priorDocument;
  }
});

test('load_failed during the active loading shell becomes a startup failure; ordinary save errors do not', async () => {
  const f = fixture('menu'); // Worker mode can still mirror menu when the restore has begun.
  const presenter = await makePresenter(f);
  const startFailures = [];
  f.bus.on('game:startFailed', (payload) => startFailures.push(payload));
  try {
    presenter.show({ id: 'restoring-save', progress: .4, label: 'Restoring save' });
    f.bus.emit('save:error', { reason: 'load_failed', slot: 'latest', error: 'save header checksum mismatch' });
    const pane = f.overlay.querySelector('[data-startup-failure]');
    assert.ok(pane);
    assert.equal(startFailures.length, 1, 'retry ownership learns about pre-finalizer restore failure');
    assert.equal(startFailures[0].stage, 'save-restore');
    assert.equal(startFailures[0].code, 'SAVE_LOAD_FAILED');
    assert.equal(pane.getAttribute('data-startup-code'), 'SAVE_LOAD_FAILED');
    assert.equal(pane.getAttribute('data-startup-stage'), 'save-restore');
    assert.equal(pane.getAttribute('data-startup-diagnostic'), 'save header checksum mismatch');
  } finally {
    presenter.destroy(); globalThis.document = f.priorDocument;
  }

  const ordinary = fixture('flight');
  const ordinaryPresenter = await makePresenter(ordinary);
  try {
    ordinaryPresenter.show({ id: 'save-write', progress: .2, label: 'Saving' });
    ordinary.bus.emit('save:error', { reason: 'disk_full', error: 'quota exceeded' });
    assert.equal(ordinary.overlay.querySelector('[data-startup-failure]'), null);
    assert.equal(ordinary.overlay.classList.contains('hidden'), true);
  } finally {
    ordinaryPresenter.destroy(); globalThis.document = ordinary.priorDocument;
  }
});

test('a current worker Continue failure offers Retry and Back before the loading shell is shown', async () => {
  const f = fixture('menu');
  f.overlay.classList.add('hidden');
  f.overlay.style.display = 'none';
  const guard = createRunTransitionGuard();
  const loads = [];
  const workerContinue = installWorkerContinueTransition(f.bus, {
    workerActive: () => true,
    isCurrent: guard.isCurrent,
    finalize: () => assert.fail('failed native restore cannot finalize'),
  });
  installGameStartRecovery(f.bus, {
    workerContinue, failRestore: (payload) => f.bus.emit('game:startFailed', payload),
  });
  f.bus.on('game:load', (payload) => {
    loads.push(payload);
    const token = guard.begin('load');
    f.state.render.admissionRunGeneration = token.generation;
    workerContinue.track(token);
  });
  const presenter = await makePresenter(f);
  try {
    const quick = { slot: 'quick' };
    f.bus.emit('game:load', quick);
    const fault = { ...quick, reason: 'load_failed', code: 'SAVE_LOAD_FAILED', stage: 'save-restore', error: 'native owner superseded' };
    f.bus.emit('save:error', { ...fault, continueAdmission: f.state.render.admissionRunGeneration });
    let pane = f.overlay.querySelector('[data-startup-failure]');
    assert.ok(pane);
    assert.equal(pane.getAttribute('data-startup-diagnostic'), fault.error);
    pane.querySelectorAll('button')[0].dispatch('click');
    assert.deepEqual(loads, [quick, quick]);
    assert.equal(f.overlay.querySelector('[data-startup-failure]'), null);

    f.bus.emit('save:error', { ...fault, continueAdmission: f.state.render.admissionRunGeneration });
    pane = f.overlay.querySelector('[data-startup-failure]');
    pane.querySelectorAll('button')[1].dispatch('click');
    assert.equal(f.overlay.querySelector('[data-startup-failure]'), null);
    assert.equal(f.bus.events.at(-1).payload.id, 'mainMenu');
    assert.equal(f.bus.events.some(({ name }) => name === 'game:save'), false);
  } finally {
    presenter.destroy(); globalThis.document = f.priorDocument;
  }
});

test('unrelated save errors do not dismiss an active New Game loading shell', async () => {
  const f = fixture('menu');
  const presenter = await makePresenter(f);
  try {
    f.bus.emit('game:new', {});
    f.state.mode = 'loading';
    f.bus.emit('mode:changed', { mode: 'loading', previousMode: 'menu' });
    f.bus.emit('game:loadingProgress', { id: 'gpu-resources', transition: 'new-game', progress: .9 });
    for (const error of [{ reason: 'settings_write_failed', slot: 'settings' }, {}]) {
      f.bus.emit('save:error', error);
      assert.equal(f.overlay.classList.contains('hidden'), false);
      assert.equal(f.overlay.getAttribute('aria-busy'), 'true');
      assert.equal(f.overlay.querySelector('[data-startup-failure]'), null);
    }
    assert.equal(f.state.mode, 'loading');
  } finally {
    presenter.destroy(); globalThis.document = f.priorDocument;
  }
});

test('unrelated save writes do not dismiss the Continue loading shell', async () => {
  const f = fixture('menu');
  const presenter = await makePresenter(f);
  try {
    f.bus.emit('game:load', { slot: 'auto' });
    f.bus.emit('save:error', { slot: 'settings', reason: 'settings_write_failed' });
    assert.equal(f.overlay.classList.contains('hidden'), false);
    assert.equal(f.overlay.getAttribute('aria-busy'), 'true');

    f.state.mode = 'loading';
    f.bus.emit('mode:changed', { mode: 'loading', previousMode: 'menu' });
    f.bus.emit('save:envelopePrepared', {
      slot: 'auto',
      data: { world: { currentSectorId: 'sector_pallas', sectors: { sector_pallas: { name: 'Pallas Drift' } } } },
    });
    f.bus.emit('save:error', save._saveTiming({
      slot: 'auto', reason: 'interval', autosave: true, started: performance.now(),
      ok: false, failure: 'write_failed',
    }));
    assert.equal(f.overlay.classList.contains('hidden'), false);
    assert.equal(f.overlay.getAttribute('aria-busy'), 'true');
    assert.equal(f.overlay.querySelector('[data-startup-failure]'), null);

    f.bus.emit('save:error', { slot: 'auto', reason: 'load_failed', error: 'Could not restore save' });
    assert.ok(f.overlay.querySelector('[data-startup-failure]'));
  } finally {
    presenter.destroy(); globalThis.document = f.priorDocument;
  }
});

test('a restore that never rode game:load arms the slate honestly and names it once the world lands', async () => {
  const f = fixture();
  const presenter = await makePresenter(f);
  try {
    // The ordinary Continue path names the slate from the prepared envelope.
    f.bus.emit('game:load', { slot: 1 });
    f.bus.emit('save:envelopePrepared', {
      slot: 1,
      data: { world: { currentSectorId: 'sector_pallas', sectors: { sector_pallas: { name: 'Pallas Drift' } } } },
    });
    f.bus.emit('save:loaded', { slot: 1 });
    const slate = f.lockup.querySelector('[data-loading-destination]');
    assert.ok(slate);
    assert.equal(slate.textContent, 'Continue · Pallas Drift');

    // An import / rollback / lane-sync restore emits no game:load and no envelopePrepared —
    // the slate must not keep showing the last trip's name while it works.
    f.bus.emit('save:restoring', { slot: 2, source: 'import' });
    // LOADING-02: the placeholder is the verb the player pressed, not a status phrase.
    assert.equal(slate.textContent, 'Continue');
    f.state.world = {
      currentSectorId: 'sector_tethys_junction',
      sectors: { sector_tethys_junction: { name: 'Tethys Junction' } },
    };
    f.bus.emit('save:loaded', { slot: 2 });
    assert.equal(slate.textContent, 'Continue · Tethys Junction');
  } finally {
    presenter.destroy(); globalThis.document = f.priorDocument;
  }
});

function armoryFixture(t) {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const bus = createBus();
  const overlay = fakeElement();
  const info = { render: { frame: 0 } };
  const state = {
    mode: 'loading',
    run: { kind: 'survival', ruleset: 'swarm', phase: 'draft', wave: 0 },
    render: trackedRender({ worldSubmittedFrames: 0, renderer: { info } }),
  };
  let armory = null;
  const document = {
    getElementById(id) { return id === 'boot-overlay' ? overlay : null; },
    querySelector(selector) { return selector.includes('[data-screen="crucibleDraft"]') ? armory : null; },
  };
  const presenter = createLoadingPresenter({ document, bus, state });
  const requests = [];
  bus.on('run:draftPickRequested', (p) => requests.push(p));
  bus.emit('game:new', { crucibleLaunch: true });
  bus.emit('game:loadingProgress', { id: 'preparing-run', progress: .08 });
  const review = presenter.reviewOpeningArmory({ wave: 0, isCurrent: () => true });
  return { presenter, requests, info, review, overlay, mount: () => { armory = { getClientRects: () => [{}] }; } };
}

test('armory rule: frames frozen (a busy machine) are not counted, so a slow compile then a mount is never skipped', (t) => {
  const f = armoryFixture(t);
  try {
    t.mock.timers.tick(10000); // 10 s with no presented frame
    assert.deepEqual(f.requests, [], 'no presented frame means the machine is busy: that time is not counted');
    f.mount();
    t.mock.timers.tick(100);
    assert.equal(f.overlay.classList.contains('hidden'), true, 'the dialog mounted and the veil lifted');
    assert.deepEqual(f.requests, [], 'a late-but-mounted armory is never skipped');
  } finally { f.presenter.destroy(); }
});

test('armory rule: frames advancing with no dialog count, and skip to the current loadout at about 10 s', (t) => {
  const f = armoryFixture(t);
  try {
    for (let i = 0; i < 98; i++) { f.info.render.frame += 1; t.mock.timers.tick(100); }
    assert.deepEqual(f.requests, [], 'under 10 s of live frames: still waiting');
    for (let i = 0; i < 6; i++) { f.info.render.frame += 1; t.mock.timers.tick(100); }
    assert.deepEqual(f.requests, [{ offerId: null }], 'frames advancing and no dialog means it should have appeared: skip (Keep current loadout) at about 10 s');
    for (let i = 0; i < 20; i++) { f.info.render.frame += 1; t.mock.timers.tick(100); }
    assert.ok(f.requests.length >= 2 && f.requests.length <= 6, 'a skip nobody answered is asked again about every 500 ms, not every poll');
  } finally { f.presenter.destroy(); }
});

test('armory rule: an absolute 30 s ceiling skips even if no frame ever advances, and a skipped armory launches, never fails', async (t) => {
  const f = armoryFixture(t);
  try {
    t.mock.timers.tick(29000);
    assert.deepEqual(f.requests, [], 'inside the ceiling with a frozen renderer: wait');
    t.mock.timers.tick(1500);
    assert.deepEqual(f.requests, [{ offerId: null }], 'the 30 s ceiling bounds the wait whatever the renderer does');
  } finally { f.presenter.destroy(); }
});

test('armory rule: one long stall that shows a single frame credits one poll, not the whole gap', (t) => {
  const f = armoryFixture(t);
  try {
    t.mock.timers.tick(10000); // a 10 s stall, renderer frozen
    f.info.render.frame += 1; // one frame appears at the end of it
    t.mock.timers.tick(100);
    assert.deepEqual(f.requests, [], 'a stalled machine that managed one frame is still busy, not live');
  } finally { f.presenter.destroy(); }
});

test('armory rule: a refused skip repeats every 500 ms and the review still resolves at the 30 s ceiling', async (t) => {
  const f = armoryFixture(t);
  try {
    let settled = null;
    f.review.then((v) => { settled = v; });
    for (let i = 0; i < 150; i++) { f.info.render.frame += 1; t.mock.timers.tick(100); }
    assert.ok(f.requests.length >= 8, `the refused skip is asked again (${f.requests.length} asks by 15 s)`);
    assert.equal(settled, null, 'still waiting before the ceiling');
    t.mock.timers.tick(15500);
    await Promise.resolve(); await Promise.resolve();
    assert.equal(settled, true, 'the ceiling ends the review so round 1 starts on the current loadout');
  } finally { f.presenter.destroy(); }
});

test('when the worker restart cannot be saved, only Back to menu is offered', async () => {
  const f = fixture();
  let returned = false;
  installGameStartRecovery(f.bus, { workerRestart: {
    restart: () => false, cancelReload() {}, backToMenu() { returned = true; },
  } });
  const presenter = await makePresenter(f);
  try {
    f.bus.emit('game:load', { slot: 'quick' });
    f.bus.emit('sim:laneFailed', { error: 'terminated', site: 'worker-error' });
    f.overlay.querySelector('[data-startup-failure]').querySelectorAll('button')[0].dispatch('click');
    const pane = f.overlay.querySelector('[data-startup-failure]');
    assert.equal(pane.querySelector('.sf-state__fills').textContent, 'Go back to the menu and launch again.');
    const buttons = pane.querySelectorAll('button');
    assert.equal(buttons.length, 1);
    assert.equal(buttons[0].textContent, 'Back to menu');
    buttons[0].dispatch('click');
    assert.equal(returned, true);
  } finally {
    presenter.destroy(); globalThis.document = f.priorDocument;
  }
});

test('the worker-unavailable pane speaks plainly, keeps engine words off the glass, and Try again re-launches', async () => {
  const f = fixture();
  const presenter = await makePresenter(f);
  try {
    f.state.mode = 'menu';
    f.bus.emit('game:startFailed', {
      code: 'SIM_WORKER_UNAVAILABLE', stage: 'sim-worker-ready', error: 'The sim worker did not answer (timeout).',
      text: 'The simulation stopped. Retry to load this flight again.',
    });
    const pane = f.overlay.querySelector('[data-startup-failure]');
    assert.ok(pane);
    const read = ['.sf-state__head', '.sf-state__fills', '.sf-state__actions'].map(s => pane.querySelector(s).textContent).join(' ');
    assert.match(read, /^The ship stopped answering\. /);
    assert.doesNotMatch(read, /worker|simulation|Stopped at|_/i);
    const buttons = pane.querySelectorAll('button');
    assert.equal(buttons[0].textContent, 'Try again');
    buttons[0].dispatch('click');
    assert.equal(f.bus.events.at(-1).name, 'game:retryStart', 'Try again asks for the same launch again');
  } finally {
    presenter.destroy(); globalThis.document = f.priorDocument;
  }
});

test('an armory closed by a pick launches round 1 the same as a skip', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const bus = createBus();
  const overlay = fakeElement();
  const state = {
    mode: 'loading',
    run: { kind: 'survival', ruleset: 'swarm', phase: 'draft', wave: 0 },
    render: trackedRender({ worldSubmittedFrames: 0 }),
  };
  let armory = { getClientRects: () => [{}] };
  const document = {
    getElementById(id) { return id === 'boot-overlay' ? overlay : null; },
    querySelector(selector) { return selector.includes('[data-screen="crucibleDraft"]') ? armory : null; },
  };
  const presenter = createLoadingPresenter({ document, bus, state });
  try {
    bus.emit('game:new', { crucibleLaunch: true });
    bus.emit('game:loadingProgress', { id: 'preparing-run', progress: .08 });
    const review = presenter.reviewOpeningArmory({ wave: 0, isCurrent: () => true });
    t.mock.timers.tick(50);
    armory = null;
    bus.emit('run:draftResolved', { wave: 0, reason: 'picked' });
    assert.equal(await review, true);
  } finally {
    presenter.destroy();
  }
});

test('V04: a repeated loading report rewrites no words; the polite label is not re-announced', async () => {
  const f = fixture();
  const presenter = await makePresenter(f);
  const label = f.parts['[data-loading-label]'];
  const detail = f.parts['[data-loading-detail]'];
  const writes = { label: 0, detail: 0 };
  for (const [key, node] of [['label', label], ['detail', detail]]) {
    let text = node._textContent;
    Object.defineProperty(node, 'textContent', {
      configurable: true,
      get() { return text; },
      set(value) { writes[key] += 1; text = String(value); },
    });
  }
  try {
    // The live gate pulse's payload shape (main.js startLoadingGatePulse).
    const gate = { id: 'authored-visuals', progress: 0.5, label: 'Building the opening scene', detail: '3 still staging' };
    f.bus.emit('game:loadingProgress', gate);
    assert.equal(detail.textContent, '3 still staging');
    const shown = label.textContent;
    const first = { ...writes };
    // The same stage again, then the loading mode edge re-showing the active stage.
    f.bus.emit('game:loadingProgress', { ...gate });
    f.bus.emit('mode:changed', { mode: 'loading', previousMode: 'menu' });
    assert.deepEqual(writes, first, 'an unchanged report must not rewrite the live label or the detail line');
    assert.equal(label.textContent, shown);
    // The heartbeat with new words writes only the detail line.
    f.bus.emit('game:loadingProgress', { ...gate, detail: '2 still staging' });
    assert.equal(detail.textContent, '2 still staging');
    assert.equal(writes.label, first.label, 'new detail words leave the label alone');
    assert.equal(writes.detail, first.detail + 1);
    // Negative control: a new stage still changes what the card says.
    f.bus.emit('game:loadingProgress', { id: 'render-pipelines', progress: 0.78 });
    assert.equal(f.overlay.dataset.loadingStage, 'render-pipelines');
    assert.equal(detail.textContent, '', 'a stage without detail still opens on a clean line');
    assert.equal(f.overlay.getAttribute('aria-busy'), 'true');
  } finally {
    presenter.destroy();
    globalThis.document = f.priorDocument;
  }
});


test('real unit steps paint immediately and a stalled actor replaces the waiting light with recovery', async () => {
  const f = fixture();
  let time = 0;
  f.doc.defaultView = { requestAnimationFrame: privateFrame, performance: { now: () => time } };
  f.doc.documentElement = new FakeElement();
  const row = new FakeElement();
  const track = row.appendChild(new FakeElement());
  track.appendChild(f.parts['[data-loading-progress]']);
  row.appendChild(f.parts['[data-loading-pct]']);
  const steps = [];
  row.dataset = new Proxy({}, { set(target, key, value) {
    if (key === 'step') steps.push(value);
    return Reflect.set(target, key, value);
  } });
  const load = getLoadSession(f.state.render);
  const req = load.beginRequirement({ generation: 3, stage: 'requiredShipMeshes',
    units: ['a', 'b', 'c'].map(id => ({ id, unstampedOk: true })) });
  const presenter = await makePresenter(f);
  try {
    presenter.show({ id: 'gpu-resources', progress: .85 });
    req.completeUnit('a');
    const detail = f.parts['[data-loading-detail]'];
    assert.match(detail.textContent, /Building ships.*1 of 3/);
    req.completeUnit('a');
    req.setStage('requiredShipMeshes');
    pumpUiFrame(time);
    assert.deepEqual(steps, ['0', '1']);
    for (const setting of ['sf-reduce-motion', 'sf-reduce-flash', '']) {
      f.doc.documentElement.className = setting;
      f.doc.hidden = !setting;
      pumpUiFrame(time += 5000);
      assert.equal(row.dataset.stalled, undefined);
    }
    f.doc.hidden = false;
    pumpUiFrame(time += 5000);
    assert.equal(row.dataset.stalled, '');
    req.completeUnit('b');
    assert.equal(row.dataset.stalled, undefined);
    req.setStage('texture-upload');
    req.setStage('shader-compile');
    req.completeUnit('c');
    assert.equal(f.parts['[data-loading-label]'].textContent, 'Compiling shaders');
    assert.match(detail.textContent, /Compiling shaders.*3 of 3/);
    assert.deepEqual(steps, ['0', '1', '2', '3']);
    assert.equal(track.getAttribute('aria-valuenow'), '100');
    assert.equal(f.overlay.getAttribute('aria-busy'), 'true', 'count alone cannot lift');
    pumpUiFrame(time += 5000);
    assert.equal(row.dataset.stalled, '');
    load.opening.currentActor = { id: 'Kestrel', leg: 'hull' };
    req.noteStall('shader-compile');
    const pane = f.overlay.querySelector('[data-startup-failure]');
    assert.equal(row.dataset.stalled, undefined);
    assert.match(pane.getAttribute('data-startup-stage-label'), /Compiling shaders.*Kestrel.*hull/);
    assert.deepEqual(pane.querySelectorAll('button').map(b => b.textContent), ['Try again', 'Back to menu']);
    f.bus.emit('mode:changed', { mode: 'flight' });
    assert.equal(f.state.mode, 'loading');
    assert.equal(f.overlay.querySelector('[data-startup-failure]'), pane);
    assert.equal(load.preparedForRun(3, null, null), false);
    assert.equal(f.bus.events.some(e => e.name === 'ui:loadingHidden'), false);
  } finally { presenter.destroy(); globalThis.document = f.priorDocument; }
});

test('a texture-budget unit failure reaches the failure pane with its bytes, GPU tier and preset', async () => {
  const f = fixture();
  f.doc.defaultView = { requestAnimationFrame: privateFrame, performance: { now: () => 0 } };
  f.doc.documentElement = new FakeElement();
  f.state.render.gpu = { tier: 'software', renderer: 'SwiftShader' };
  f.state.settings = { video: { qualityPreset: 'low' } };
  const load = getLoadSession(f.state.render);
  const req = load.beginRequirement({ generation: 3, stage: 'texture-upload',
    units: [{ id: 'tex', unstampedOk: true }] });
  const presenter = await makePresenter(f);
  try {
    presenter.show({ id: 'gpu-resources', progress: .85 });
    const bytes = { used: 402653184, requested: 67108864, limit: 402653184 };
    const error = new Error('GPU texture allocation exceeds the selected graphics preset');
    error.code = 'SF_TEXTURE_BUDGET';
    error.bytes = bytes;
    assert.equal(req.failUnit('tex', error, 'texture-upload'), true);
    assert.deepEqual(req.snapshot().failure.bytes, bytes,
      'failureView surfaces error.bytes at the source, through the real requirement');
    const pane = f.overlay.querySelector('[data-startup-failure]');
    assert.ok(pane, 'the retry verdict raises the failure pane');
    assert.equal(pane.getAttribute('data-startup-code'), 'SF_TEXTURE_BUDGET');
    assert.equal(pane.getAttribute('data-startup-bytes-used'), String(bytes.used));
    assert.equal(pane.getAttribute('data-startup-bytes-requested'), String(bytes.requested));
    assert.equal(pane.getAttribute('data-startup-bytes-limit'), String(bytes.limit));
    assert.equal(pane.getAttribute('data-gpu-tier'), 'software');
    assert.equal(pane.getAttribute('data-gpu-renderer'), 'SwiftShader');
    assert.equal(pane.getAttribute('data-quality-preset'), 'low');
  } finally { presenter.destroy(); globalThis.document = f.priorDocument; }
});

test('Retry carries the requirement, rejects late work and reveals only the new submission', async () => {
  const f = fixture();
  f.doc.defaultView.requestAnimationFrame = privateFrame;
  const render = f.state.render;
  render.renderer = { info: { render: { frame: 1 } } };
  f.state.world = { currentSectorId: 'helios' };
  const key = { generation: 3, arrival: 'helios', contextEpoch: null };
  const load = getLoadSession(render);
  const presenter = await makePresenter(f);
  const off = installGameStartRecovery(f.bus, { currentGeneration: () => render.admissionRunGeneration });
  try {
    f.bus.emit('game:new', {});
    const req = load.beginRequirement({ ...key, stage: 'submission', units: [{ id: 'pilot' }] });
    const old = Promise.withResolvers();
    req.subscribeUnit('pilot', old.promise, { receipt: key });
    req.noteStall('submission');
    f.overlay.querySelector('[data-startup-failure]').querySelectorAll('button')[0].dispatch('click');
    const replay = f.bus.events.filter(e => e.name === 'game:new').at(-1);
    const { replayToken } = replay.payload;
    assert.ok(replayToken);
    render.admissionRunGeneration = 4;
    f.bus.emit('game:loadingProgress', { id: 'sim-worker-ready', progress: .08 });
    const next = replaceLoadSession(null, f.state, { reason: 'mode-loading', generation: 4, carryGeneration: 4,
      carryToken: replayToken, carryArrival: 'helios' });
    assert.equal(next.requirement, req);
    f.bus.emit('mode:changed', { mode: 'loading' });
    const liveKey = { ...key, generation: 4 };
    req.adoptKey(liveKey);
    old.resolve(true);
    await old.promise;
    assert.equal(req.progress().completedUnits, 0);
    assert.equal(f.overlay.style.display, 'flex');
    req.completeUnit('pilot', liveKey);
    req.markAttached(liveKey);
    req.noteGpuReceipt(liveKey);
    assert.equal(next.preparedForRun(4, 'helios', null), true);
    f.state.mode = 'flight';
    f.bus.emit('mode:changed', { mode: 'flight' });
    render.renderer.info.render.frame++;
    for (let i = 0; i < 8; i++) pumpUiFrame(i * 16);
    assert.equal(f.overlay.style.display, 'flex');
    assert.equal(req.noteSubmittedFrame(key), false);
    req.noteSubmittedFrame(liveKey);
    for (let i = 8; i < 14; i++) pumpUiFrame(i * 16);
    assert.equal(f.overlay.style.display, 'none');
    assert.equal(f.bus.events.filter(e => e.name === 'ui:loadingHidden').length, 1);
  } finally { off(); presenter.destroy(); globalThis.document = f.priorDocument; }
});

test('skipping the boot film leaves the load pending and a replacement pauses the retained movie', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { getBootVisualizer } = await import('../src/ui/bootVisualizer.js');
  const f = fixture();
  const video = new FakeElement('video');
  let pauses = 0;
  Object.assign(video, { paused: true, currentTime: 0, load() {}, play() { this.paused = false; },
    pause() { this.paused = true; pauses++; }, removeEventListener() {} });
  f.overlay.insertBefore = node => f.overlay.appendChild(node);
  f.doc.getElementById = id => id === 'boot-overlay' ? f.overlay : id === 'boot-intro-video' ? video : null;
  f.doc.defaultView = { setTimeout, clearTimeout };
  const movie = getBootVisualizer(f.doc);
  const presenter = await makePresenter(f);
  try {
    presenter.show({ id: 'boot-menu', progress: .95 });
    movie.skipFilm();
    assert.equal(movie.inspect().status, 'skipped');
    assert.equal(f.overlay.style.display, 'flex');
    assert.equal(f.bus.events.some(e => e.name === 'ui:loadingHidden'), false);
    f.bus.emit('game:new', {});
    const before = pauses;
    f.bus.emit('game:load', { slot: 'latest' });
    assert.ok(pauses > before);
    assert.equal(movie.inspect().wanted, true);
    assert.equal(f.overlay.getAttribute('aria-busy'), 'true');
    presenter.hide({ completed: false });
    assert.equal(movie.inspect().wanted, false);
  } finally { presenter.destroy(); globalThis.document = f.priorDocument; }
});
