// Under a 30 fps cap on a 60 Hz panel the runner presents every other rAF callback. The
// presented wall interval (presentationFrame.presentElapsedS) covers both callbacks, so the
// free-frame branches (title film, held death frame, pause / menus / docked stage) and the
// HUD registry owners must advance one wall second of UI time per wall second, not 0.5 s.
import assert from 'node:assert/strict';
import test from 'node:test';

import { createPresentationRunner } from '../src/core/loop.js';
import { createPresentationRegistry } from '../src/runtime/presentationRegistry.js';
import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { render as rendererSystem } from '../src/render/renderer.js';
import { vfx as vfxSystem } from '../src/render/vfx.js';
import { feel as feelSystem } from '../src/render/feel.js';
import { ui as uiSystem } from '../src/ui/uiRoot.js';

function stubWorkerClock() {
  return {
    clockOwner: 'worker-local',
    advance() { throw new Error('rAF must not advance a worker-owned clock'); },
    prepareWithoutAdvance() { return { steps: 0, shedBacklog: false, shedSteps: 0, accumulator: 0 }; },
    consumeLatestCompletedTick() { return 0; },
    interpolationAlpha() { return 0; },
    setLifecycleGeneration() {},
    setClockActive() {},
    close() { return true; },
    getDiagnostics() { return {}; },
    fixedDt: 1 / 60,
  };
}

function patch(object, name, value, restore) {
  restore.push([object, name, Object.getOwnPropertyDescriptor(object, name)]);
  object[name] = value;
}

function restoreAll(restore) {
  for (const [object, name, descriptor] of restore.reverse()) {
    if (descriptor) Object.defineProperty(object, name, descriptor);
    else delete object[name];
  }
}

// Drive the real presentation runner and the real presentation registry for one wall second of
// 60 Hz callbacks at an explicit 30 fps cap. Returns the dt sums every consumer actually received.
function runOneCappedSecond({ state: configureState, patchSingletons }) {
  const restore = [];
  const state = createGameState(4242);
  state.settings.video.frameCap = 30;
  state.settings.video.vsync = true;
  state.render.displayHz = 60;
  const uiDts = [], feelDts = [], diagDts = [], hudDts = new Map();
  const originalHud = [];
  patch(rendererSystem, 'prepareFrame', () => true, restore);
  patch(rendererSystem, 'drawPreparedFrame', () => true, restore);
  patch(vfxSystem, 'update', () => {}, restore);
  patch(feelSystem, 'frame', (dt) => { feelDts.push(dt); }, restore);
  patch(uiSystem, 'frame', (dt) => { uiDts.push(dt); }, restore);
  patchSingletons(restore);
  configureState(state);
  state.render.diagnostics = { update(dt) { diagDts.push(dt); } };

  const registry = createPresentationRegistry({ state, bus: createBus(), helpers: {}, simLane: 'worker' });
  const updateOrder = new Set(registry.runtimeManifest.authoritativeUpdateOrderIds);
  const hud = [...new Set(registry.systems)].filter(system =>
    updateOrder.has(system.name) && typeof system.update === 'function');
  assert.ok(hud.length >= 2, 'the real registry has HUD owners to pace');
  for (const system of hud) {
    originalHud.push([system, system.update]);
    system.update = (dt) => { hudDts.set(system.name, (hudDts.get(system.name) || 0) + dt); };
  }

  const queued = [];
  let now = 0;
  const runner = createPresentationRunner(state, registry, stubWorkerClock(), {
    requestFrame(callback) { queued.push(callback); return queued.length; },
    cancelFrame() { queued.length = 0; },
    nowMs: () => now,
    visibilityTarget: null,
    lifecyclePort: null,
    inputResumeTarget: null,
  });
  try {
    for (let i = 0; i < 60; i += 1) {
      now += 1000 / 60;
      const callback = queued.shift();
      assert.ok(callback, `callback ${i} scheduled`);
      callback(now);
    }
    const diagnostics = runner.getDiagnostics();
    return {
      uiDts, feelDts, diagDts, hudDts, hudCount: hud.length,
      presents: uiDts.length,
      skips: diagnostics.frameCapSkips,
    };
  } finally {
    runner.close();
    for (const [system, update] of originalHud) system.update = update;
    restoreAll(restore);
  }
}

function sum(values) {
  return values.reduce((total, value) => total + value, 0);
}

function assertFullSpeed(label, result) {
  assert.ok(result.presents >= 28 && result.presents <= 32,
    `${label}: 60 callbacks at a 30 fps cap present about 30 times (got ${result.presents})`);
  assert.ok(result.skips >= 25, `${label}: the cap must skip callbacks (skips=${result.skips})`);
  const uiTime = sum(result.uiDts);
  assert.ok(Math.abs(uiTime - 1) < 0.02,
    `${label}: UI advances 1.0 s per wall second under the cap (got ${uiTime.toFixed(4)} s)`);
  assert.ok(Math.abs(sum(result.feelDts) - 1) < 0.02,
    `${label}: feel advances on the same presented wall interval (got ${sum(result.feelDts).toFixed(4)} s)`);
  for (const [name, total] of result.hudDts) {
    assert.ok(Math.abs(total - 1) < 0.02,
      `${label}: HUD owner ${name} gets the accumulated presented dt (got ${total.toFixed(4)} s)`);
  }
  assert.equal(result.hudDts.size, result.hudCount, `${label}: every HUD owner updated each present`);
  assert.ok(Math.abs(sum(result.diagDts) - 1) < 0.02,
    `${label}: render diagnostics get the accumulated presented dt (got ${sum(result.diagDts).toFixed(4)} s)`);
}

test('pause advances 1.0 s of UI and HUD time per wall second at a 30 fps cap', () => {
  assertFullSpeed('pause', runOneCappedSecond({
    state: (state) => {
      state.mode = 'paused';
      state.ui.screenStack = ['pause'];
      state.ui.docked = false;
    },
    patchSingletons() {},
  }));
});

test('a docked station stage advances 1.0 s of UI and HUD time per wall second at a 30 fps cap', () => {
  assertFullSpeed('dock', runOneCappedSecond({
    state: (state) => {
      state.mode = 'flight';
      state.ui.screenStack = [];
      state.ui.docked = true;
    },
    patchSingletons() {},
  }));
});

test('the title film advances 1.0 s of UI and HUD time per wall second at a 30 fps cap', () => {
  assertFullSpeed('title film', runOneCappedSecond({
    state: (state) => {
      state.mode = 'menu';
      state.ui.screenStack = [];
      state.ui.docked = false;
    },
    patchSingletons: (restore) => {
      patch(uiSystem, 'isTitleCinematicActive', () => true, restore);
    },
  }));
});

test('a held death frame advances 1.0 s of UI time per wall second at a 30 fps cap', () => {
  assertFullSpeed('held death frame', runOneCappedSecond({
    state: (state) => {
      state.mode = 'flight';
      state.ui.screenStack = [];
      state.ui.docked = false;
    },
    patchSingletons: (restore) => {
      patch(feelSystem, 'isDeathBellFrameHeld', () => true, restore);
    },
  }));
});
