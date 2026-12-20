import assert from 'node:assert/strict';
import test from 'node:test';
import { createBus } from '../src/core/eventBus.js';
import { startLoop } from '../src/core/loop.js';
import { getLoadSession, loadOwnsFrame } from '../src/core/loadSession.js';
import { createTitleInput } from '../src/ui/titleEntry.js';
import { createLoadingPresenter } from '../src/ui/loadingPresenter.js';
import { getSharedLoadingDriver } from '../src/ui/loadingProgressDriver.js';
import { ui } from '../src/ui/uiRoot.js';
import {
  onUiFrame, requestUiFrame, startBrowserFrameHost, uiFrameClockBusy,
} from '../src/ui/uiFrameClock.js';

// Load the same controller the title imports, without starting the game.
globalThis.__SF_TITLE_HANDOFF__ = true;
const { bindFlightClipCapture } = await import('../src/main.js')
  .finally(() => { delete globalThis.__SF_TITLE_HANDOFF__; });

function browser() {
  const frames = new Map();
  let now = 0, serial = 0;
  const win = {
    performance: { now: () => now }, setTimeout, clearTimeout,
    requestAnimationFrame(callback) { frames.set(++serial, callback); return serial; },
    cancelAnimationFrame(id) { frames.delete(id); },
  };
  class Element extends EventTarget {
    style = {};
    dataset = {};
    classList = { add: v => this.classes.add(v), remove: v => this.classes.delete(v), contains: v => this.classes.has(v) };
    classes = new Set();
    setAttribute() {}
    querySelector() { return null; }
    insertBefore() {}
    appendChild() {}
  }
  const overlay = new Element(), bar = new Element();
  overlay.classList.add('hidden');
  const video = Object.assign(new Element(), {
    paused: true, currentTime: 0, readyState: 4,
    play() { this.paused = false; return Promise.resolve(); },
    pause() { this.paused = true; },
    load() {},
  });
  const document = {
    defaultView: win, createElement: () => new Element(),
    body: { dataset: {}, classList: { contains: () => false, toggle() {} } },
    getElementById: id => id === 'boot-overlay' ? overlay : id === 'boot-intro-video' ? video : null,
    querySelector: key => key === '[data-loading-progress]' ? bar : null,
  };
  function pump() {
    assert.equal(frames.size, 1, 'one pending callback before dispatch');
    const [[id, fn]] = frames;
    frames.delete(id);
    now += 1000 / 60;
    if (!video.paused) {
      video.currentTime += 1 / 60;
      video.dispatchEvent(new Event('timeupdate'));
    }
    fn(now);
    assert.equal(frames.size, 1, 'one successor after dispatch');
    assert.ok(frames.has(id + 1), 'the pending callback was never cancelled and reposted');
  }
  return { win, document, overlay, video, bar, frames, pump };
}

test('one browser callback carries title input, covered film, capped flight and return to title', t => {
  const { win, document, overlay, video, bar, frames, pump } = browser();
  const previous = globalThis.document;
  globalThis.document = document;
  t.after(() => {
    if (previous === undefined) delete globalThis.document;
    else globalThis.document = previous;
  });
  const bus = createBus();
  const state = {
    mode: 'menu', timeScale: 1, tick: 0, simTime: 0, accumulator: 0, input: { actions: {} }, ui: {},
    settings: { video: { frameCap: 30 }, capture: { recordFlightClips: false } },
    render: { renderer: { info: { render: { frame: 0 } } }, worldSubmittedFrames: 0 },
  };
  const switchMode = mode => {
    const previousMode = state.mode;
    state.mode = mode;
    bus.emit('mode:changed', { mode, previousMode });
  };
  const phases = [];
  const frameHost = startBrowserFrameHost(win);
  const progress = getSharedLoadingDriver(document, win);
  progress.report({ id: 'boot-modules', progress: .01 });
  progress.start();
  win.navigator = { getGamepads() { phases.push('title'); return []; } };
  const pad = createTitleInput({ document, window: win });
  frameHost.setTitleInput(pad);
  const shell = createLoadingPresenter({ document, bus, state });
  const stopShell = onUiFrame(time => { phases.push(['shell', time]); });
  const root = Object.assign(Object.create(ui), {
    state, bus, input: { tick() { phases.push('controls'); } },
  });
  const load = getLoadSession(state);
  load.paint.tracked = true;
  const render = {
    submitOpeningPicture() {
      state.render.renderer.info.render.frame++;
      load.paint.firstPlayableFrameAt = win.performance.now();
      return true;
    },
  };
  const registry = {
    get: name => name === 'ui' ? root : name === 'render' ? render : null,
    renderUpdate(presentationFrame) {
      phases.push('present');
      state.render.worldSubmittedFrames++;
      root.frame(presentationFrame.worldFrame.uiDt, state);
    },
  };
  const simulationRunner = {
    prepareWithoutAdvance() { phases.push('lane'); return { steps: 0, shedBacklog: false, shedSteps: 0 }; },
    interpolationAlpha: () => 1, consumeLatestCompletedTick: () => 0,
  };
  let loop, starts = 0;
  const disposeClips = bindFlightClipCapture(state, bus, {
    install() { starts++; }, uninstall() {},
  });
  t.after(() => { disposeClips(); stopShell(); shell.destroy(); loop?.close(); frameHost.stop(); });
  function check(...expected) {
    phases.length = 0;
    pump();
    assert.deepEqual(phases, expected.map(x => x === 'shell' ? [x, win.performance.now()] : x));
  }
  check('title', 'shell');
  requestUiFrame(() => {
    bus.emit('game:load', { slot: 'latest' });
    switchMode('loading');
    loop = startLoop(state, registry, { frameHost, simulationRunner, nowMs: win.performance.now });
  });
  check('title', 'shell');
  assert.ok(loadOwnsFrame(state));
  const before = parseFloat(bar.style.transform.slice(7));
  bus.emit('game:loadingProgress', { id: 'authored-library', progress: .25 });
  check('controls', 'lane', 'shell');
  assert.equal(pad.isStopped(), true);
  check('controls', 'lane', 'shell');
  assert.equal(overlay.dataset.bootVisualState, 'video', 'native playback reported two distinct frames under cover');
  assert.ok(parseFloat(bar.style.transform.slice(7)) > before, 'the same bar advances while the world is covered');
  // LOAD-16: the shell lifts on the session requirement's verdict, never on painted
  // gauges. Publish the session's own requirement and drive it ready (LOAD-16 contract:
  // prepared units + attachment + GPU receipt + a matching submitted frame).
  const requirement = load.beginRequirement({
    generation: state.render.admissionRunGeneration ?? null,
    arrival: state.world?.currentSectorId ?? null,
    contextEpoch: state.contextRestoreSeq ?? null,
    stage: 'openingGpuResidency', units: [{ id: 'leaf:test' }],
  });
  requirement.completeUnit('leaf:test', { contextEpoch: state.contextRestoreSeq ?? null });
  requirement.markAttached({ contextEpoch: state.contextRestoreSeq ?? null });
  requirement.noteGpuReceipt({ contextEpoch: state.contextRestoreSeq ?? null });
  requirement.noteSubmittedFrame({
    generation: state.render.admissionRunGeneration ?? null,
    arrival: state.world?.currentSectorId ?? null,
    contextEpoch: state.contextRestoreSeq ?? null,
  });
  switchMode('flight');
  for (let i = 0; i < 10 && !overlay.classList.contains('hidden'); i++) pump();
  assert.equal(overlay.classList.contains('hidden'), true, 'the shell reached reveal on the single queue');
  assert.equal(video.paused, true);
  assert.equal(state.render.worldSubmittedFrames, 1);
  const toggle = enabled => {
    state.settings.capture.recordFlightClips = enabled;
    bus.emit('settings:changed', { section: 'capture', key: 'recordFlightClips', value: enabled });
  };
  toggle(true);
  toggle(false);
  toggle(true);
  toggle(true);
  check('controls', 'lane', 'shell');
  assert.ok(loop.getDiagnostics().frameCapSkips > 0);
  check('controls', 'lane', 'shell', 'present');
  assert.equal(starts, 0);
  switchMode('menu');
  check('controls', 'lane', 'shell');
  assert.equal(starts, 1, 'leaving flight installs the pending director even on a skipped frame');
  check('controls', 'lane', 'shell', 'present');
  assert.equal(starts, 1);
  assert.equal(root._fe || 0, 0, 'the real UI frame completed without a second shell pump');
  assert.equal(loop.getDiagnostics().frameErrorCount, 0);
  loop.close();
  assert.equal(frames.size, 0);
  stopShell();
  shell.destroy();
  assert.equal(uiFrameClockBusy(), false);
});
