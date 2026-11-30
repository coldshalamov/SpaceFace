import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { beginBootWork, reportBootWork } from '../src/core/bootWork.js';
import { installGameStartRecovery } from '../src/core/gameStartRecovery.js';
import { createRunTransitionGuard } from '../src/core/runTransitionGuard.js';
import { installWorkerContinueTransition } from '../src/runtime/workerContinueTransition.js';
import { save } from '../src/save/saveSystem.js';
import { createLoadingPresenter } from '../src/ui/loadingPresenter.js';

test('loading presenter replaces a frozen route with stage progress and releases it at flight', () => {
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
  assert.equal(label.textContent, 'Building the scene');
  assert.equal(detail.textContent, 'Loading only assets visible at launch');
  assert.equal(progress.style.width, '50%');

  bus.emit('mode:changed', { mode: 'loading', previousMode: 'menu' });
  assert.equal(label.textContent, 'Building the scene',
    'the loading mode event must not overwrite a truthful New Game stage with Continue copy');

  bus.emit('mode:changed', { mode: 'flight', previousMode: 'loading' });
  assert.equal(overlay.classList.contains('hidden'), true);
  assert.equal(overlay.attributes.get('aria-busy'), 'false');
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
  assert.equal(detail.textContent, 'Compiling the shaders — 12 of 40');
  programs.update(40);
  reportBootWork(rendererOwner, { kind: 'cook-step', step: 'wait.prepareLiveSectorBeforeFlight', outcome: 'resolved' });
  await new Promise((resolve) => setTimeout(resolve, 150));
  assert.equal(detail.textContent, 'Warming up — step 1 done');
  presenter.destroy();
});

test('loading mode has useful Continue copy before asset-stage events arrive', () => {
  const bus = createBus();
  const overlay = fakeElement();
  const label = fakeElement();
  const document = {
    getElementById: () => overlay,
    querySelector: (selector) => selector === '[data-loading-label]' ? label : null,
  };
  createLoadingPresenter({ document, bus });
  bus.emit('mode:changed', { mode: 'loading', previousMode: 'menu' });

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
  // A pumpable rAF: the presenter's smoothing loop only exists when an animation clock does.
  let rafQueue = [];
  const prevRaf = globalThis.requestAnimationFrame;
  const prevCancel = globalThis.cancelAnimationFrame;
  globalThis.requestAnimationFrame = (fn) => { rafQueue.push(fn); return rafQueue.length; };
  globalThis.cancelAnimationFrame = () => { rafQueue = []; };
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
    const width = () => parseFloat(progress.style.width) || 0;
    // Drain one queued frame per pump step, handing the loop a deterministic clock.
    let clock = 0;
    const pump = (frames, stepMs = 16.7) => {
      const seen = [];
      for (let i = 0; i < frames; i++) {
        const q = rafQueue; rafQueue = [];
        clock += stepMs;
        for (const fn of q) fn(clock);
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
    globalThis.cancelAnimationFrame = prevCancel;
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
  const precompile = readFileSync(new URL('../src/render/precompile.js', import.meta.url), 'utf8');
  const readiness = readFileSync(new URL('../src/render/pipelineReadiness.js', import.meta.url), 'utf8');
  const renderer = readFileSync(new URL('../src/render/renderer.js', import.meta.url), 'utf8');

  assert.match(html, /data-loading-label/);
  assert.match(html, /data-loading-detail/);
  assert.match(html, /data-loading-progress/);
  assert.match(main, /createLoadingPresenter\(\{ document, bus, state \}\)/,
    'main wires the presenter with state so the flight handoff can wait for a real presented frame');
  assert.match(main, /reportProgress:\s*\(stage\)\s*=>[\s\S]{0,240}?bus\.emit\('game:loadingProgress'/,
    'the New Game transition must report its stage publishes through game:loadingProgress');
  assert.match(main, /yieldForPresentation:\s*nextPaint/);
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
  assert.doesNotMatch(renderer, /loadingAdmission[\s\S]{0,300}?warmScenePipelines/,
    'startup pipeline admission must not force-render the authored batch on the main thread');
  assert.doesNotMatch(precompile,
    /residentBufferWarm\s*=\s*await\s+warmResidentSceneWithShadowPipelines/,
    'startup precompile must not render the complete live scene under the loading shell');
  assert.match(renderer, /captureOpeningPipelinePlan/, 'startup must expose the broad compatibility capture');
  assert.match(renderer, /state\.mode === 'loading'[\s\S]{0,700}?opening-submission-plan-owns-first-picture/,
    'loading must bypass the broad authored-root watermark');
  assert.doesNotMatch(readiness, /compileCurrentPipelines|waitForAuthoredGpuResidency/,
    'startup must never invoke the diagnostic installed-scene compiler or a moving residency wait');
  assert.match(renderer, /this\.state\.mode === 'loading'\) return false/,
    'the covered world must not render behind the loading shell');
  assert.match(renderer, /_deferNoncriticalMeshStreaming[\s\S]{0,1500}?_meshReconcileDirty = true/,
    'noncritical sector roots must resume only after the first completed flight draw');
  assert.match(renderer, /createOpeningSubmissionPlan/, 'startup must build an exact first-picture leaf plan');
  assert.match(renderer, /state\.render\.captureOpeningSubmissionPlan/,
    'startup must capture an exact first-picture leaf plan');
  assert.doesNotMatch(renderer, /state\.render\.prepareOpeningGpuResources[\s\S]{0,1800}?_renderOpeningPostFrame\(/,
    'the loading path must not render a hidden discovery frame');
  assert.match(renderer, /opening-submission-plan-owns-first-picture/,
    'speculative global loading pipeline work must yield to exact first-picture admission');
  assert.doesNotMatch(renderer, /deferredStartupPrecompile|backgroundPipelinePrecompileReady/,
    'current-sector shader admission must not begin after the first playable frame');
  assert.match(renderer, /gpu\.software[\s\S]{0,300}?bounded on-demand pipeline admission/,
    'software renderers must not pay a multi-second speculative sector compile');
  assert.match(renderer, /state\.render\.dynResScale = softwareEmergency\.dynFloor[\s\S]{0,120}?this\._applySize\(\)/,
    'software renderers must begin at their emergency scale instead of freezing the first full-size frame');
});

test('flight handoff keeps the shell up until the renderer presents past the mode change', () => {
  // The held-canvas bug: mode -> flight used to drop the shell while the canvas still showed the
  // frozen menu-era picture. With a state wired in, the hide must wait for info.render.frame
  // (three's presented-frame counter — info.frame does not exist) to advance.
  let rafQueue = [];
  const prevRaf = globalThis.requestAnimationFrame;
  const prevCancel = globalThis.cancelAnimationFrame;
  globalThis.requestAnimationFrame = (fn) => { rafQueue.push(fn); return rafQueue.length; };
  globalThis.cancelAnimationFrame = () => { rafQueue = []; };
  try {
    const bus = createBus();
    const overlay = fakeElement();
    const document = { getElementById: () => overlay, querySelector: () => null };
    const info = { render: { frame: 10 } };
    const state = { render: { renderer: { info } } };
    const presenter = createLoadingPresenter({ document, bus, state });
    const pump = (frames) => {
      for (let i = 0; i < frames; i++) {
        const q = rafQueue; rafQueue = [];
        for (const fn of q) fn(i * 16.7);
      }
    };

    bus.emit('game:loadingProgress', { id: 'entering-flight', progress: 0.96 });
    assert.equal(overlay.classList.contains('hidden'), false);

    bus.emit('mode:changed', { mode: 'flight', previousMode: 'loading' });
    pump(3);
    assert.equal(overlay.classList.contains('hidden'), false,
      'the mode flag alone must not drop the shell — the canvas still holds the old picture');

    info.render.frame = 11; // the first real flight present
    pump(2);
    assert.equal(overlay.classList.contains('hidden'), true,
      'the shell lifts once a real frame has been presented');
    presenter.destroy();
  } finally {
    globalThis.requestAnimationFrame = prevRaf;
    globalThis.cancelAnimationFrame = prevCancel;
  }
});

test('a mounted opening Swarm armory releases the veil without a world submission', () => {
  const bus = createBus();
  const overlay = fakeElement();
  const frames = new Map();
  let frameId = 0;
  const pump = () => {
    const queued = [...frames.values()];
    frames.clear();
    for (const callback of queued) callback(16.7);
  };
  const state = {
    mode: 'loading',
    run: { kind: 'survival', ruleset: 'swarm', phase: 'draft', wave: 0 },
    render: { renderer: { info: { render: { frame: 10 } } }, firstPlayableFrameAt: null, worldSubmittedFrames: 0 },
  };
  let armory = null;
  const document = {
    defaultView: {
      requestAnimationFrame(callback) { frames.set(++frameId, callback); return frameId; },
      cancelAnimationFrame(id) { frames.delete(id); },
    },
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
    assert.equal(state.render.flightVeilHoldsSim, true);

    armory = { getClientRects: () => [{}] };
    pump();
    assert.equal(overlay.classList.contains('hidden'), true);
    assert.equal(state.render.veilLiftReason, 'opening-armory');
    assert.equal(state.render.firstPlayableFrameAt, null);
    assert.equal(state.render.worldSubmittedFrames, 0);
    assert.equal(state.render.flightVeilHoldsSim, false, 'the armory owns the pause once it is revealed');
  } finally {
    presenter.destroy();
  }
});

test('the first mounted worker paint reveals the veil and the next releases the simulation', () => {
  const bus = createBus();
  const overlay = fakeElement();
  const frames = new Map();
  let frameId = 0;
  const document = {
    defaultView: {
      requestAnimationFrame(callback) { frames.set(++frameId, callback); return frameId; },
      cancelAnimationFrame(id) { frames.delete(id); },
    },
    getElementById(id) { return id === 'boot-overlay' ? overlay : null; },
    querySelector: () => null,
  };
  const pump = () => {
    const callbacks = [...frames.values()];
    frames.clear();
    for (const callback of callbacks) callback(16.7);
  };
  const render = { renderer: { info: { render: { frame: 10 } } }, worldSubmittedFrames: 1,
    firstPlayableFrameAt: null, workerOpeningPaints: 0 };
  const state = { mode: 'loading', render };
  const presenter = createLoadingPresenter({ document, bus, state });
  try {
    bus.emit('game:loadingProgress', { id: 'entering-flight', progress: .96 });
    pump();
    assert.equal(overlay.classList.contains('hidden'), false);

    render.workerPicture = {};
    render.workerOpeningPaints = 1;
    render.firstPlayableFrameAt = 1234;
    state.mode = 'flight';
    bus.emit('mode:changed', { mode: 'flight', previousMode: 'loading' });
    pump();
    assert.equal(overlay.classList.contains('hidden'), true);
    assert.equal(render.veilLiftReason, 'first-draw');
    assert.equal(render.flightVeilHoldsSim, true);

    render.renderer.info.render.frame++;
    render.worldSubmittedFrames++;
    pump();
    assert.equal(render.flightVeilHoldsSim, true);
    render.workerOpeningPaints++;
    pump();
    assert.equal(render.flightVeilHoldsSim, false);
  } finally {
    presenter.destroy();
  }
});

test('Continue reveals an exact mounted worker picture and holds for a fresh submit from the active owner', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  for (const handback of ['none', 'restored', 'uncovered-timeout', 'covered-timeout']) {
    const retireWorker = handback !== 'none';
    const bus = createBus();
    const overlay = fakeElement();
    const frames = new Map();
    let frameId = 0;
    const document = {
      defaultView: {
        requestAnimationFrame(callback) { frames.set(++frameId, callback); return frameId; },
        cancelAnimationFrame(id) { frames.delete(id); },
      },
      getElementById(id) { return id === 'boot-overlay' ? overlay : null; },
      querySelector: () => null,
    };
    const pump = () => {
      const callbacks = [...frames.values()];
      frames.clear();
      for (const callback of callbacks) callback(16.7);
    };
    const windowBaseline = retireWorker ? 4 : 0;
    let failures = 0;
    const admission = { admission: 5, submittedFrame: 0, uncoveredFrame: 0, fail: () => failures++ };
    const render = { renderer: { info: { render: { frame: 10 } } }, worldSubmittedFrames: windowBaseline,
      firstPlayableFrameAt: null, admissionRunGeneration: 5, continueAdmission: admission };
    const state = { mode: 'loading', render };
    const presenter = createLoadingPresenter({ document, bus, state });
    try {
      bus.emit('game:loadingProgress', { id: 'entering-flight', progress: 0.96, transition: 'continue' });
      pump();
      assert.equal(overlay.classList.contains('hidden'), false);

      if (handback === 'covered-timeout') {
        render.workerPictureRecovering = true;
        state.mode = 'flight';
        bus.emit('mode:changed', { mode: 'flight', previousMode: 'loading' });
        pump();
        t.mock.timers.tick(21000);
        pump();
        assert.equal(failures, 0, 'the covered deadline waits for owned recovery');
        assert.equal(overlay.classList.contains('hidden'), false);
        render.workerPictureRecovering = false;
        pump();
        t.mock.timers.tick(20000);
        assert.equal(failures, 1, 'the resumed covered deadline still rejects a missing picture');
        continue;
      }

      render.workerPicture = {};
      render.firstPlayableFrameAt = 1234;
      admission.workerSubmission = { picture: { coverageTick: 120, presentationSequence: 1 }, sequence: 1 };
      admission.workerSubmittedFrame = 1;
      state.mode = 'flight';
      bus.emit('mode:changed', { mode: 'flight', previousMode: 'loading' });
      pump();
      assert.equal(overlay.classList.contains('hidden'), true);
      assert.equal(admission.submittedFrame, 0);
      assert.equal(render.veilLiftReason, 'first-draw');
      assert.equal(render.flightVeilHoldsSim, true);
      pump();
      assert.equal(admission.uncoveredFrame, 0, 'the mounted frame is the reveal baseline');
      assert.equal(render.flightVeilHoldsSim, true);

      if (retireWorker) {
        delete render.workerPicture;
        render.workerPictureRecovering = true;
        pump();
        t.mock.timers.tick(5000);
        pump();
        assert.equal(failures, 0, 'the uncovered deadline waits for owned recovery');
        assert.equal(render.flightVeilHoldsSim, true);
        admission.workerSubmittedFrame = 2;
        admission.submittedFrame = windowBaseline;
        render.worldSubmittedFrames++;
        render.workerPictureRecovering = false;
        pump();
        assert.equal(admission.uncoveredFrame, 0, 'the retired worker and a generic window draw cannot release');
        assert.equal(render.flightVeilHoldsSim, true);
        if (handback === 'uncovered-timeout') {
          t.mock.timers.tick(1599);
          assert.equal(failures, 0, 'recovery gets a new full uncovered-frame deadline');
          t.mock.timers.tick(1);
          assert.equal(failures, 1, 'missing an exact uncovered frame after recovery still fails');
          assert.equal(admission.uncoveredFrame, 0);
          continue;
        }
        admission.submittedFrame = render.worldSubmittedFrames;
      } else {
        admission.workerSubmittedFrame = 2;
      }
      pump();
      assert.equal(admission.uncoveredFrame, retireWorker ? windowBaseline + 1 : 2);
      assert.equal(render.flightVeilHoldsSim, false);
      assert.equal(failures, 0);
    } finally {
      presenter.destroy();
    }
  }
});

test('Swarm reviews Equipment under the loading clock and re-covers on accepted Launch', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const bus = createBus();
  const overlay = fakeElement();
  const state = {
    mode: 'loading',
    run: { kind: 'survival', ruleset: 'swarm', phase: 'draft', wave: 0 },
    render: { firstPlayableFrameAt: null, worldSubmittedFrames: 0 },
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
    assert.equal(state.render.firstPlayableFrameAt, null);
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

test('flight reveal also waits for the opening first draw, bounded by a cap', (t) => {
  // HUD over a black world: a presented frame is not the world when the opening submission's
  // first draw is still pending. The veil waits for that stamp; the cap lifts it anyway and says so.
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const rafQueue = new Map();
  let nextRaf = 0;
  const prevRaf = globalThis.requestAnimationFrame;
  const prevCancel = globalThis.cancelAnimationFrame;
  const prevInfo = console.info;
  const infos = [];
  globalThis.requestAnimationFrame = (fn) => { rafQueue.set(++nextRaf, fn); return nextRaf; };
  globalThis.cancelAnimationFrame = (id) => { rafQueue.delete(id); };
  console.info = (...a) => infos.push(a);
  try {
    const pump = (frames) => {
      for (let i = 0; i < frames; i++) {
        const current = [...rafQueue.values()];
        rafQueue.clear();
        for (const fn of current) fn(i * 16.7);
      }
    };
    const run = () => {
      const bus = createBus();
      const overlay = fakeElement();
      const document = { getElementById: () => overlay, querySelector: () => null };
      const info = { render: { frame: 10 } };
      const state = { mode: 'loading', render: { renderer: { info }, firstPlayableFrameAt: null, worldSubmittedFrames: 0 } };
      const presenter = createLoadingPresenter({ document, bus, state });
      const hiddenReceipts = [];
      bus.on('ui:loadingHidden', receipt => hiddenReceipts.push(receipt));
      bus.emit('game:loadingProgress', { id: 'entering-flight', progress: 0.96 });
      state.mode = 'flight';
      bus.emit('mode:changed', { mode: 'flight', previousMode: 'loading' });
      info.render.frame = 11;
      pump(3);
      return { overlay, state, presenter, bus, hiddenReceipts };
    };

    const a = run();
    assert.equal(a.overlay.classList.contains('hidden'), false,
      'a presented frame before the first playable paint must keep the veil up');
    assert.equal(a.state.render.flightVeilHoldsSim, true, 'the veil holds the sim while it waits');
    a.state.render.firstPlayableFrameAt = 1234;
    a.bus.emit('game:loadingProgress', { id: 'late-gpu-progress', progress: .9 });
    pump(2);
    assert.equal(a.overlay.classList.contains('hidden'), true,
      'stale progress after flight cannot cancel the reveal after the first playable paint lands');
    assert.equal(a.state.render.veilLiftReason, 'first-draw');
    assert.equal(a.state.render.veilStage, undefined, 'a quick first draw never shows the stage label');
    assert.equal(a.state.render.flightVeilHoldsSim, true,
      'the sim stays held until a world picture has been submitted after visual reveal');
    a.state.render.renderer.info.render.frame += 1; pump(1);
    assert.equal(a.state.render.flightVeilHoldsSim, true, 'an unrelated renderer draw cannot release the sim');
    a.state.render.worldSubmittedFrames += 1; pump(1);
    assert.equal(a.state.render.flightVeilHoldsSim, false, 'the first uncovered world submit releases the sim');
    assert.equal(a.overlay.style.display, 'flex');
    assert.deepEqual(a.hiddenReceipts, [], 'clock release does not advance the loading-hidden receipt');
    t.mock.timers.tick(600);
    assert.equal(a.overlay.style.display, 'none');
    assert.deepEqual(a.hiddenReceipts, [{ mode: 'flight' }]);
    a.presenter.destroy();

    const b = run();
    t.mock.timers.tick(2900); pump(1);
    assert.equal(b.state.render.veilStage, undefined, 'no stage label inside the short grace');
    t.mock.timers.tick(200); pump(1);
    assert.equal(b.state.render.veilStage, 'rendering-sector', 'a long first-draw wait names its stage');
    t.mock.timers.tick(16800); pump(1);
    assert.equal(b.overlay.classList.contains('hidden'), false, 'still waiting before the cap');
    t.mock.timers.tick(200); pump(1);
    assert.equal(b.overlay.classList.contains('hidden'), true, 'the cap lifts the veil so it cannot stick');
    assert.equal(b.state.render.veilLiftReason, 'cap');
    t.mock.timers.tick(600 + 1000); pump(1);
    assert.equal(b.state.render.flightVeilHoldsSim, false, 'a capped lift releases the sim too (bounded fallback)');
    assert.ok(infos.some((x) => /first-draw cap/.test(String(x[0]))), 'a capped lift is logged');
    b.presenter.destroy();

    const c = run();
    c.state.render.firstPlayableFrameAt = 1;
    pump(2);
    const oldRelease = [...rafQueue.values()].at(-1);
    assert.equal(typeof oldRelease, 'function');
    assert.equal(c.overlay.classList.contains('hidden'), true);
    assert.equal(c.state.render.flightVeilHoldsSim, true);

    c.state.mode = 'loading';
    c.bus.emit('mode:changed', { mode: 'loading', previousMode: 'flight' });
    assert.equal(c.overlay.classList.contains('hidden'), false);
    assert.equal(c.state.render.flightVeilHoldsSim, false);
    c.state.render.firstPlayableFrameAt = null;
    c.state.mode = 'flight';
    c.bus.emit('mode:changed', { mode: 'flight', previousMode: 'loading' });
    c.state.render.renderer.info.render.frame += 1;
    c.state.render.firstPlayableFrameAt = 2;
    pump(2);
    assert.equal(c.state.render.flightVeilHoldsSim, true);
    c.state.render.worldSubmittedFrames += 1;
    oldRelease(0); // An already dispatched callback can outlive its cancellation.
    assert.equal(c.state.render.flightVeilHoldsSim, true, 'the old reveal cannot release the replacement');
    pump(1);
    assert.equal(c.state.render.flightVeilHoldsSim, false);
    t.mock.timers.tick(600);
    assert.deepEqual(c.hiddenReceipts, [{ mode: 'flight' }], 'only the replacement shell reports cleanup');
    c.presenter.destroy();

    // A renderer submit and the presenter rAF that consumes it are separate callbacks.
    // A timer can reach the presenter first during a stall, after the exact frame was drawn.
    const d = run();
    let failures = 0;
    d.state.render.admissionRunGeneration = 5;
    d.state.render.continueAdmission = { admission: 5, submittedFrame: 0, fail: () => { failures++; } };
    d.state.render.firstPlayableFrameAt = 1;
    pump(2);
    assert.equal(d.overlay.classList.contains('hidden'), true);
    assert.equal(d.state.render.flightVeilHoldsSim, true);
    d.state.render.worldSubmittedFrames = 1;
    d.state.render.continueAdmission.submittedFrame = 1;
    t.mock.timers.tick(600 + 1000);
    assert.equal(failures, 0, 'the timeout consumes the exact submitted Continue frame');
    assert.equal(d.state.render.continueAdmission.uncoveredFrame, 1);
    assert.equal(d.state.render.flightVeilHoldsSim, false);
    d.presenter.destroy();
  } finally {
    globalThis.requestAnimationFrame = prevRaf;
    globalThis.cancelAnimationFrame = prevCancel;
    console.info = prevInfo;
  }
});

test('the flight veil holds the sim: presentationRunner advances nothing while flightVeilHoldsSim', async () => {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('../src/core/presentationRunner.js', import.meta.url), 'utf8');
  assert.match(src, /const flightVeilHeld = \(\) => !!\(state\.render && state\.render\.flightVeilHoldsSim === true\);/);
  // Held frames prepare without advancing, except the veil warm steps (one fixed step per
  // presented frame, cap 1, at most VEIL_WARM_MAX_STEPS per hold) that move the cold first step
  // and first interval ticks behind the veil.
  assert.match(src, /const stepResult = warmStep\s*\? simulationRunner\.advance\(warmDt, 1, 1\)\s*: restoring \|\| workerPumpOwnsClock \|\| veilHeld\s*\? \(!restoring && !veilHeld[^\n]*\n(?:[^\n]*\n){2}\s*: simulationRunner\.prepareWithoutAdvance\(\)\)/);
  assert.match(src, /if \(veilWarm\.count >= VEIL_WARM_MAX_STEPS\) return false;/);
  assert.match(src, /const VEIL_WARM_MAX_STEPS = 8;/);
  // Worker lane: the veil pauses the worker clock, so the bounded warm is queued as explicit
  // single worker steps instead of a main-thread advance.
  assert.match(src, /const workerWarmStep = warmEligible && workerPumpOwnsClock\s*&& typeof simulationRunner\.stepOnce === 'function' && simulationRunner\.stepOnce\(\) !== false;/);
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

async function makePresenter(f) {
  const { createLoadingPresenter } = await import('../src/ui/loadingPresenter.js');
  return createLoadingPresenter({ document: f.doc, bus: f.bus, state: f.state, hideDelayMs: 5 });
}

test('a startup failure cancels an uncovered reveal before its world submit', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const f = fixture();
  const queue = new Map();
  let nextRaf = 0;
  f.doc.defaultView.requestAnimationFrame = fn => { queue.set(++nextRaf, fn); return nextRaf; };
  f.doc.defaultView.cancelAnimationFrame = id => { queue.delete(id); };
  const pump = () => {
    const current = [...queue.values()];
    queue.clear();
    current.forEach(fn => fn(0));
  };
  Object.assign(f.state.render, {
    renderer: { info: { render: { frame: 10 } } }, firstPlayableFrameAt: null, worldSubmittedFrames: 0,
  });
  const presenter = createLoadingPresenter({ document: f.doc, bus: f.bus, state: f.state });
  try {
    f.state.mode = 'flight';
    f.bus.emit('mode:changed', { mode: 'flight', previousMode: 'loading' });
    f.state.render.renderer.info.render.frame += 1;
    f.state.render.firstPlayableFrameAt = 1;
    pump();
    t.mock.timers.tick(200);
    assert.equal(f.overlay.classList.contains('hidden'), true);
    assert.equal(f.state.render.flightVeilHoldsSim, true);

    f.bus.emit('game:startFailed', { generation: 3, code: 'OPENING_PAINT_DEADLINE' });
    assert.ok(f.overlay.querySelector('[data-startup-failure]'));
    assert.equal(f.state.render.flightVeilHoldsSim, false);
    assert.equal(f.overlay.classList.contains('hidden'), false);
    f.state.render.worldSubmittedFrames += 1;
    t.mock.timers.tick(1600);
    pump();
    assert.equal(f.overlay.style.display, 'flex');
    assert.equal(f.bus.events.some(event => event.name === 'ui:loadingHidden'), false);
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
    assert.equal(pane.querySelector('.sf-state__word').textContent, 'LOADING INTERRUPTED');
    assert.equal(pane.querySelector('.sf-state__fills').textContent,
      'Retry to load this flight again, or return to the menu.');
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
    assert.deepEqual(buttons.map((button) => button.textContent), ['Retry', 'Back to menu']);
    buttons[0].dispatch('click');
    assert.equal(f.bus.events.at(-1).name, 'game:retryStart');
    assert.equal(f.overlay.querySelector('[data-startup-failure]'), pane,
      'retry keeps the explanation until the new launch actually begins');
    buttons[1].dispatch('click');
    assert.deepEqual(f.bus.events.slice(-3).map((event) => event.name),
      ['game:exitToMenu', 'ui:closeAll', 'ui:pushScreen']);
    assert.equal(f.bus.events.at(-1).payload.id, 'mainMenu');
    assert.equal(f.overlay.querySelector('[data-startup-failure]'), null);
    assert.equal(f.overlay.classList.contains('hidden'), true, 'Back is the explicit dismissal action');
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
  installGameStartRecovery(f.bus);
  const guard = createRunTransitionGuard();
  const loads = [];
  const track = installWorkerContinueTransition(f.bus, {
    workerActive: () => true,
    isCurrent: guard.isCurrent,
    finalize: () => assert.fail('failed native restore cannot finalize'),
    fail: (payload) => f.bus.emit('game:startFailed', payload),
  });
  f.bus.on('game:load', (payload) => {
    loads.push(payload);
    const token = guard.begin('load');
    f.state.render.admissionRunGeneration = token.generation;
    track(token);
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
