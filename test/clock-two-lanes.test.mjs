// CLOCK-2 — which clock each presentation lane takes (src/render/worldFrame.js header).
//
// CLOCK-1 moved the camera and feel onto the presented world delta. That froze Photo mode's free
// camera (the world is paused, so the world delta is 0) and made the steered camera and the red hit
// overlays crawl at 0.15x during the level-up pick and 0.35x in bullet time. Now:
//   - steered framing (follow, leads, zoom) and Photo's free camera run on the wall present step;
//   - world-attached camera motion (impact shake) runs on the world delta;
//   - feel's damage vignette fades on the wall step.
// The Photo case drives the REAL renderer prepareFrame (no stub) so a call-site regression fails.
import test from 'node:test';
import assert from 'node:assert/strict';

import { runRenderUpdatePhase } from '../src/core/renderUpdatePhase.js';
import { beginWorldFrame, getWorldFrame } from '../src/render/worldFrame.js';
import { createChaseCamera } from '../src/render/camera.js';
import { render } from '../src/render/renderer.js';
import { enterPhotoForTest } from './helpers/photoPresentation.mjs';
import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { createTimeEffects } from '../src/core/timeEffects.js';
import { feel as feelDefinition } from '../src/render/feel.js';
import { fakeDom } from './helpers/fake-dom.mjs';

const WALL = 1 / 60;
function cameraStep(gameDt = WALL) {
  return beginWorldFrame({ wallDt: WALL, presentedS: getWorldFrame().gameT + gameDt,
    worldState: gameDt > 0 ? 'running' : 'held' });
}

function chaseState() {
  const player = {
    id: 1, type: 'ship', alive: true, pos: { x: 0, z: 0 }, prevPos: { x: 0, z: 0 }, vel: { x: 0, z: 0 },
    radius: 7, mass: 20, maxSpeed: 120, flags: {}, data: {},
  };
  return {
    mode: 'flight', tick: 1, simTime: 1, timeScale: 1, playerId: 1, entities: new Map([[1, player]]),
    player: {}, settings: { video: { fov: 50 } }, camera: { zoom: 144, tilt: 60, trauma: 0, focus: { x: 0, z: 0 } },
    input: { axes: { x: 0, z: 0 } }, ui: { screenStack: [], docked: false }, render: {},
  };
}

test('Photo presentation pans through the real renderer prepareFrame while the world stays frozen', () => {
  // Run as a packaged release does: the presented-pose-age recorder (src/render/poseAgeRecorder.js:96-97)
  // is dev-only measurement and starts a 20 ms setInterval that would keep this process alive forever.
  const hadDevFlag = Object.hasOwn(globalThis, '__SPACEFACE_DEV__');
  const previousDevFlag = globalThis.__SPACEFACE_DEV__;
  globalThis.__SPACEFACE_DEV__ = false;
  try {
  const player = {
    id: 1, type: 'ship', alive: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 },
    radius: 7, mass: 20, maxSpeed: 120, flags: {}, data: {},
  };
  const state = {
    mode: 'paused', tick: 42, simTime: 0.7, timeScale: 0, playerId: 1, entities: new Map([[1, player]]),
    player: {}, settings: { video: { fov: 50, bloom: true } },
    camera: { zoom: 144, tilt: 60, trauma: 0, focus: { x: 0, z: 0 } },
    input: { axes: { x: 0, z: 0 } }, ui: { screenStack: ['pause'], docked: false },
    render: { renderer: { toneMappingExposure: 0.93 }, renderGraph: { setPhotoFilters() {} } },
  };
  const camera = createChaseCamera(state, { innerWidth: 1600, innerHeight: 900 });
  camera.snapToPlayer();
  const photo = enterPhotoForTest(state);
  photo.inputX = 1;
  // The real prepareFrame. Only the heavy scene-sync lanes that need a GPU scene are stubbed.
  const owner = Object.assign(Object.create(render), {
    state, cam: camera, _contextLost: false, _rendererResourcesDisposed: false,
    _snapshotFence: null, _presentationWorld: null, _meshes: new Map(), _meshBuildQueue: [], _meshBuildQueueHead: 0,
    _presentationPublisher: { consume: () => ({}), getLastAppliedSequence: () => null },
    syncEntityViews() {}, _syncAuthoredInstanceSubmission() {}, _syncAsteroidInstanceSubmission() {},
    drawPreparedFrame() { return true; },
  });
  const feelDts = [];
  const before = camera.obj.position.x;
  const focusBefore = photo.focusX;
  for (let i = 0; i < 3; i++) {
    runRenderUpdatePhase({
      state, render: owner, presentationFrame: { sequence: i + 1,
        worldFrame: beginWorldFrame({ wallDt: WALL, worldState: 'paused' }) },
      vfx: { update() {} }, feel: { frame(dt) { feelDts.push(dt); } }, ui: { frame() {} },
    });
  }
  assert.ok(photo.focusX > focusBefore, `the free camera's focus pans on wall time (${photo.focusX})`);
  assert.ok(camera.obj.position.x > before, `the camera moves: ${before} -> ${camera.obj.position.x}`);
  assert.deepEqual(feelDts, [0, 0, 0], 'the world stays frozen for feel');
  assert.deepEqual([state.tick, state.simTime, state.timeScale], [42, 0.7, 0]);
  } finally {
    if (hadDevFlag) globalThis.__SPACEFACE_DEV__ = previousDevFlag; else delete globalThis.__SPACEFACE_DEV__;
  }
});

test('steered framing follows at wall speed in slow motion; camera trauma stays zero (R10: camera shake is gone)', () => {
  const run = (worldScale) => {
    const state = chaseState();
    const camera = createChaseCamera(state, { innerWidth: 1600, innerHeight: 900 });
    camera.snapToPlayer();
    camera.follow(cameraStep(), 1); // bind the camera to the ship where it is
    const player = state.entities.get(1);
    player.pos.x = 60; player.prevPos.x = 60;
    for (let i = 0; i < 20; i++) camera.follow(cameraStep(WALL * worldScale), 1);
    return { focus: state.camera.focus.x, trauma: state.camera.trauma };
  };
  const full = run(1);
  const pick = run(0.15); // the level-up pick's time scale
  assert.ok(full.focus > 5 && full.focus < 60, `the camera eases after the moved ship (${full.focus.toFixed(2)})`);
  assert.ok(Math.abs(pick.focus - full.focus) < 1e-6,
    `framing converges at the same wall speed at 0.15x (${pick.focus.toFixed(3)} vs ${full.focus.toFixed(3)})`);
  assert.equal(full.trauma, 0, 'R10: camera shake is gone — full-speed steering never raises camera trauma');
  assert.equal(pick.trauma, 0, 'R10: camera shake is gone — slow-motion steering never raises camera trauma');
});

test('a held world holds the steered camera too: one still picture', () => {
  const state = chaseState();
  const camera = createChaseCamera(state, { innerWidth: 1600, innerHeight: 900 });
  camera.snapToPlayer();
  camera.follow(cameraStep(), 1); // bind the camera to the ship where it is
  const player = state.entities.get(1);
  // The ship flies for a few frames: the follow spring trails it.
  for (let i = 1; i <= 8; i++) {
    player.prevPos.x = player.pos.x;
    player.pos.x = i * 3;
    camera.follow(cameraStep(), 1);
  }
  const trailing = state.camera.focus.x;
  assert.ok(trailing < player.pos.x, 'the spring is still trailing the ship');
  // The stream stalls: the world holds (zero world delta) while wall time runs on.
  player.prevPos.x = player.pos.x;
  for (let i = 0; i < 10; i++) camera.follow(cameraStep(0), 1);
  assert.equal(state.camera.focus.x, trailing, 'zero world delta: the framing does not slide on its own');
});

test('the damage vignette fades on wall time even while the world crawls', () => {
  const previousDocument = globalThis.document;
  const previousWindow = globalThis.window;
  const doc = fakeDom();
  const make = doc.createElement;
  doc.body = doc._make('body');
  doc.createElement = (tag) => {
    const node = make(tag);
    node.isConnected = true;
    if (tag === 'canvas') node.getContext = () => ({
      clearRect() {}, fillRect() {}, beginPath() {}, moveTo() {}, lineTo() {}, stroke() {},
      createLinearGradient() { return { addColorStop() {} }; },
      createRadialGradient() { return { addColorStop() {} }; },
    });
    return node;
  };
  globalThis.document = doc;
  globalThis.window = { innerWidth: 1280, innerHeight: 720 };
  const fade = (worldDt) => {
    const state = createGameState(4242);
    state.mode = 'flight';
    state.ui.screenStack = [];
    state.ui.docked = false;
    const feel = Object.create(feelDefinition);
    feel.init({ state, bus: createBus(), timeEffects: createTimeEffects(state), helpers: {} });
    try {
      feel._vig = 0.5;
      for (let i = 0; i < 15; i++) feel.frame(worldDt, state, WALL);
      return feel._vig;
    } finally {
      feel.destroy();
    }
  };
  try {
    const full = fade(WALL);
    const pick = fade(WALL * 0.15);
    assert.ok(full < 0.5, `the vignette fades (${full.toFixed(3)})`);
    assert.ok(Math.abs(pick - full) < 1e-9, `same wall-time fade at 0.15x (${pick} vs ${full})`);
  } finally {
    if (previousDocument === undefined) delete globalThis.document; else globalThis.document = previousDocument;
    if (previousWindow === undefined) delete globalThis.window; else globalThis.window = previousWindow;
  }
});
