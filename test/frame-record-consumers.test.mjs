import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createPresentationRunner } from '../src/core/presentationRunner.js';
import { runRenderUpdatePhase } from '../src/core/renderUpdatePhase.js';
import { createTimeEffects } from '../src/core/timeEffects.js';
import { mountProExperiencesBrowser } from '../src/features/proExperiencesBrowser.js';
import { SITE, SCENARIOS } from '../src/features/industrialDisasters/scenarios.js';
import { releaseBombPresentation } from '../src/render/bombPresentation.js';
import { getWorldFrame, resetWorldFrame } from '../src/render/worldFrame.js';

// Use the real frame host and phase. The worker publishes newest-first history,
// and has no accumulator-alpha API. The renderer stands in for the GL context.
function host(t, { cap = 0, mode = 'flight' } = {}) {
  const state = createGameState(47);
  state.mode = mode;
  state.timeScale = 1;
  state.settings.video.frameCap = cap;
  state.settings.video.vsync = !!cap;
  state.render.displayHz = 60;
  state.ui.screenStack = [];
  state.ui.docked = false;
  const bus = createBus();
  const frames = [];
  let now = 1000, next, seen;
  t.mock.method(performance, 'now', () => now);
  const history = { count: 3, ticks: [62, 61, 60].map(tick => ({ tick, simTime: tick / 60, rate: 1, epoch: 1 })) };
  const simulation = {
    clockOwner: 'worker-local', fixedDt: 1 / 60,
    readFrameTicks: () => history,
    prepareWithoutAdvance: () => ({ steps: 0, shedSteps: 0, accumulator: 0 }),
    consumeLatestCompletedTick: () => 0, getDiagnostics: () => ({}),
    setClockActive() {}, setLifecycleGeneration() {}, close() {},
  };
  const render = {
    prepareFrame(alpha, dt, frame) {
      seen.alpha = alpha;
      seen.steer = frame.worldFrame.steerDt;
      return true;
    },
    drawPreparedFrame: () => true,
  };
  const ui = { frame(dt) { seen.ui = dt; } };
  const registry = {
    get() { return null; },
    renderUpdate(presentationFrame) {
      seen = { world: presentationFrame.worldFrame };
      const accepted = runRenderUpdatePhase({ state, bus, render, ui, presentationFrame,
        vfx: { update(dt) { seen.vfx = dt; } },
        feel: { frame(dt, _state, wall) { seen.feel = dt; seen.wall = wall; } },
      });
      seen.after = getWorldFrame();
      frames.push(seen);
      return accepted;
    },
  };
  const runner = createPresentationRunner(state, registry, simulation, {
    requestFrame(callback) { next = callback; return 1; }, cancelFrame() {},
    nowMs: () => now, visibilityTarget: null, focusTarget: null, lifecyclePort: null, inputResumeTarget: null,
  });
  t.after(() => { runner.close(); resetWorldFrame(); });
  return { state, bus, render, ui, frames, history, draw(ms, rate = 1) {
    now = ms;
    history.ticks[0].rate = rate;
    next(now);
    return frames.at(-1);
  } };
}

test('uneven publications draw the bomb collar and Hinge Works body at the presented hull fraction', t => {
  const { state, bus, history, draw } = host(t);
  const scene = state.render.scene = new THREE.Scene();
  state.world.currentSectorId = SITE.sectorId;
  state.world.frameOrigin = { ...SITE.anchor };
  const role = SCENARIOS.drift.bodies[0];
  const body = (id, type, data) => ({
    id, type, data, alive: true, hull: 100, rot: 0, radius: 6, vel: { x: 8, z: 0 },
    prevPos: { ...SITE.anchor }, pos: { x: SITE.anchor.x + 20, z: SITE.anchor.z },
  });
  const bomb = body(3, 'bomb', { bombId: 'bomb_frag', phase: 'drift', spawnedAt: 0, armed: true });
  const cargo = body(4, 'payload', { placeId: role.assetId, industrialDisasterRole: role.role,
    industrialDisasterSiteId: SITE.id });
  const ship = body(1, 'ship', {});
  state.playerId = ship.id;
  state.entityList = [ship, bomb, cargo];
  state.entities = new Map(state.entityList.map(entity => [entity.id, entity]));
  const mount = mountProExperiencesBrowser({ state, bus, helpers: {},
    buildPlace(descriptor) {
      descriptor.presentationAdmission = 'ready';
      const root = new THREE.Group();
      root.userData.authoredAssetState = 'authored';
      return root;
    },
    disposePlace() {},
  });
  t.after(() => { mount.destroy(); releaseBombPresentation(state); });
  for (const [ms, tick] of [[1017, 62], [1024, 62], [1047, 64]]) {
    history.ticks.forEach((row, index) => { row.tick = tick - index; row.simTime = row.tick / 60; });
    const frame = draw(ms);
    assert.equal(frame.alpha, frame.world.bracket.alpha);
    assert.ok(frame.alpha > 0 && frame.alpha < 1);
    const x = 20 * frame.alpha;
    const collar = scene.getObjectByName('BombFieldTelegraphs');
    assert.ok(Math.abs(collar.geometry.attributes.position.getX(0) - x) < 1e-4);
    const setPiece = scene.getObjectByName(`HingeWorks_${role.role}_${role.assetId}`);
    assert.ok(Math.abs(setPiece.position.x - x) < 1e-4);
    assert.equal(frame.vfx, frame.world.gameDt);
    assert.equal(frame.feel, frame.world.gameDt);
  }
});

test('a refused frame expires a timed impact at the page deadline and retains only its release easing', t => {
  const { state, render, draw } = host(t);
  const effects = createTimeEffects(state);
  effects.holdFor('test:hero', { scale: 0.001, holdMs: 45, easeOutMs: 15 });
  const impact = draw(1020, 0.001);
  assert.equal(impact.steer, impact.world.wallDt * 0.001);
  assert.equal(impact.vfx, impact.world.gameDt);
  render._contextLost = true;
  draw(1044, 0.001);
  assert.equal(state.timeScale, 0.001);
  draw(1045, 0.001);
  assert.equal(state.timeScale, 1);
  assert.deepEqual(effects.describeRequests(), {});
  render._contextLost = false;
  const releasing = draw(1055, 0.6);
  assert.equal(releasing.steer, releasing.world.wallDt * 0.6);
  const ordinary = draw(1060, 0.88);
  assert.equal(ordinary.steer, ordinary.world.wallDt, 'ordinary time dilation keeps steering responsive');
  assert.equal(ordinary.vfx, ordinary.world.gameDt);
});

test('a 30 Hz title film keeps the whole elapsed interval without opening another world frame', t => {
  const { ui, frames, draw } = host(t, { mode: 'menu', cap: 30 });
  ui.isTitleCinematicActive = () => true;
  for (let i = 1; i <= 15; i++) draw(1000 + i * 1000 / 60);
  assert.ok(frames.length > 3 && frames.length < 15);
  for (const frame of frames.slice(2)) {
    assert.ok(Math.abs(frame.ui - 1 / 30) < 1e-8);
    assert.equal(frame.feel, frame.ui);
    assert.equal(frame.ui, frame.world.wallDt);
    assert.equal(frame.world.gameDt, 0);
    assert.equal(frame.after, frame.world);
  }
});
