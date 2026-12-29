import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import test from 'node:test';
import * as THREE from 'three';
import { noteBodyDrawn } from '../src/render/entityMeshVisibility.js';
import { readVisualFlight } from '../scripts/lib/visualProbeFlight.mjs';
import { createTimeEffects, readLocalTimeEffectsSnapshot, applyRemoteTimeEffectsSnapshot } from '../src/core/timeEffects.js';
import { createLoadSession, createLoadRequirement } from '../src/core/loadSession.js';
import { FixedStepClock } from '../src/core/clock.js';
import { captureFlightCanvas, exerciseControls, flightResponse, observeFlightControls, readFlightFrame } from '../scripts/probe-flight-visual.mjs';
import { prepareShipObserver, sampleVisualStability, watchVisualStability } from '../scripts/probe-ship-visual-stability.mjs';

test('visual admission waits for the player, the submitted world and the actual veil release', t => {
  const player = { alive: true, hull: 1, mesh: {} };
  const session = { paint: { firstPlayableFrameAt: 1 }, veil: { holdsSim: true } };
  const state = { mode: 'flight', tick: 2, playerId: 3, entities: new Map([[3, player]]),
    render: { worldSubmittedFrames: 0, loadSession: session } };
  globalThis.window = { SF: { state } };
  globalThis.document = { querySelector: () => null,
    getElementById: id => id === 'screens' ? { getAttribute: () => 'true' } : null };
  t.after(() => { delete globalThis.window; delete globalThis.document; });
  assert.equal(readVisualFlight(), false);
  state.render.worldSubmittedFrames++;
  assert.equal(readVisualFlight(), false);
  session.veil.holdsSim = false;
  assert.deepEqual(readVisualFlight(), { frame: 1, tick: 2, playerId: 3 });
  player.alive = false;
  assert.equal(readVisualFlight(), false);
  document.querySelector = () => ({ getAttribute: () => 'startup rejected' });
  assert.deepEqual(readVisualFlight(), { failed: 'startup rejected' });
});

test('turn verdict requires a new tick, submitted frame, same pilot and rendered bank across the yaw seam', () => {
  const before = { player: 7, frame: 3, tick: 4, rot: Math.PI - 0.04 };
  const after = { player: 7, frame: 4, tick: 5, rot: -Math.PI + 0.04, bank: 0.2, hullRotX: 0.1 };
  assert.ok(flightResponse('right', before, after));
  for (const diff of [{ player: 5 }, { frame: 3 }, { tick: 4 }, { bank: -0.2 }, { hullRotX: 0 }]) {
    assert.equal(flightResponse('right', before, { ...after, ...diff }), false);
  }
});

test('the real stock controls require movement, boost expenditure, braking and reverse in fresh frames', async () => {
  const samples = [
    {}, { rot: 0.1, bank: 0.1, hullRotX: 0.1 }, { rot: 0.1 }, { rot: 0.1 },
    { bank: -0.1, hullRotX: -0.1 }, {}, {}, { lateral: 2 },
    { x: 3, forward: 25, speed: 25 }, { speed: 90, boosting: true, energy: 70 },
    { speed: 63 }, { forward: -3 },
  ].map((sample, i) => ({ player: 7, frame: i, tick: 12 * i, x: 0, z: 0, rot: 0,
    angVel: 0, forward: 0, lateral: 0, speed: 0, energy: 100, ...sample }));
  const keys = [];
  let edge, before, wrongKey = false, disposed = 0;
  const observer = {
    read() {
      const current = samples.shift() || before;
      const result = { edge, current, frames: [current], drawMs: 16, scale: 1 };
      before = current;
      return result;
    },
    stop() { disposed++; },
  };
  const page = {
    evaluateHandle: async fn => {
      assert.equal(fn, observeFlightControls);
      return { evaluate: async read => read(observer), dispose() {} };
    },
    keyboard: {
      down(code) { keys.push('+' + code); edge = { code: wrongKey ? 'KeyX' : code, down: true, before }; },
      up(code) { keys.push('-' + code); edge = { code, down: false, before }; },
    },
    waitForTimeout: async () => assert.fail('unexpected extra sample'),
  };
  const result = await exerciseControls(page, () => {});
  assert.deepEqual(keys, ['+KeyD', '-KeyD', '+KeyA', '-KeyA', '+Period', '-Period', '+KeyW',
    '+ShiftLeft', '-ShiftLeft', '-KeyW', '+KeyX', '-KeyX', '+KeyS', '-KeyS']);
  assert.equal(flightResponse('boost', result.throttle, { ...result.boost, energy: 100 }), false);
  assert.equal(flightResponse('reverse', result.brake, { ...result.reverse, forward: 0 }), false);
  wrongKey = true;
  samples.push(result.initial, result.right);
  page.waitForTimeout = async () => {};
  await assert.rejects(exerciseControls(page, () => {}, 0), /No right response/);
  assert.deepEqual(keys.slice(-2), ['+KeyD', '-KeyD']);
  assert.equal(disposed, 2);
});

test('stability counts only distinct submissions and rejects a missing final ship', async t => {
  const render = { worldSubmittedFrames: 1 };
  globalThis.window = { location: new URL('../', import.meta.url) };
  let callbacks = 0;
  globalThis.requestAnimationFrame = fn => setImmediate(() => {
    if (++callbacks % 2 === 0) render.worldSubmittedFrames++;
    fn();
  });
  t.after(() => { delete globalThis.window; delete globalThis.requestAnimationFrame; });
  const page = new EventEmitter();
  page.evaluateHandle = fn => fn();
  const observerModules = prepareShipObserver(page);
  await observerModules;
  assert.equal(window.SF, undefined, 'module preparation needs no state and creates no flight');
  window.SF = { state: { render, entityList: [] } };
  const submissions = [], phases = [];
  page.evaluate = (fn, args) => {
    t.mock.method(console, 'debug', text => {
      const row = JSON.parse(text.slice(args.progressPrefix.length));
      if (row.sampled === 0) phases.push(row.phase);
      else submissions.push(row.submitted);
      page.emit('console', { type: () => 'debug', text: () => text });
    });
    return fn(args);
  };
  const result = await watchVisualStability(page, {
    observerModules, frames: 3, warmupFrames: 1, minInspectedFrames: 2, sampleMs: 1000, resolveMs: 90_000,
  });
  assert.deepEqual(submissions, [1, 2, 3]);
  assert.deepEqual(phases, ['checking graphics context', 'using prepared modules', 'waiting for first inspection']);
  assert.equal(page.listenerCount('console'), 0);
  assert.equal(callbacks, 4);
  assert.equal(result.inspectedFrameCount, 2);
  assert.equal(result.failures[0].reason, 'player-ship-missing-from-final-visual-snapshot');
});

test('a pending module handle cannot extend the first fresh-frame deadline or hide a rejected import', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const page = new EventEmitter();
  page.evaluate = () => assert.fail('no inspection without modules');
  page.evaluateHandle = () => new Promise(() => {});
  const failed = assert.rejects(watchVisualStability(page, {
    observerModules: prepareShipObserver(page), sampleMs: 360_000,
  }), /stopped receiving fresh frames.*awaiting prepared modules/);
  await Promise.resolve();
  t.mock.timers.tick(35_000);
  await failed;
  page.evaluateHandle = async () => { throw new Error('observer import failed'); };
  await assert.rejects(watchVisualStability(page, {
    observerModules: prepareShipObserver(page), sampleMs: 360_000,
  }), /observer import failed/);
  assert.equal(page.listenerCount('console'), 0);
});

test('starting observer imports records the last world frame without extending the stall limit', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const page = new EventEmitter();
  page.evaluate = (_, { progressPrefix }) => new Promise(() => {
    setTimeout(() => page.emit('console', {
      type: () => 'debug', text: () => progressPrefix + JSON.stringify({
        phase: 'loading observer modules', sampled: 0, worldSubmittedFrames: 2,
      }),
    }), 34_000);
  });
  const failed = assert.rejects(watchVisualStability(page, { sampleMs: 360_000 }, {
    errorIssues: () => [],
  }), /loading observer modules.*"worldSubmittedFrames":2/);
  await Promise.resolve();
  t.mock.timers.tick(35_000);
  await failed;
  assert.equal(page.listenerCount('console'), 0);
});

test('the host reports a stalled page with the last fresh frame, failure and browser error', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const page = new EventEmitter();
  let report;
  page.evaluate = (_, { progressPrefix }) => {
    report = row => page.emit('console', {
      type: () => 'debug', text: () => progressPrefix + JSON.stringify(row),
    });
    return new Promise(() => {}); // stalled renderer, even its page timers cannot run
  };
  const result = watchVisualStability(page, { sampleMs: 360_000, resolveMs: 90_000 }, {
    errorIssues: () => [{ type: 'error', text: 'WebGL context lost' }],
  });
  const failed = assert.rejects(result, error => {
    assert.match(error.message, /stopped receiving fresh frames/);
    assert.match(error.message, /"sampled":90.*"submitted":105.*"tick":1000/);
    assert.match(error.message, /visible-ship-root-hidden/);
    assert.match(error.message, /WebGL context lost/);
    return true;
  });
  await Promise.resolve();
  t.mock.timers.tick(34_000);
  report({ phase: 'resolving', sampled: 90, submitted: 105, tick: 1000, firstFailure: { reason: 'visible-ship-root-hidden' } });
  t.mock.timers.tick(34_000);
  await new Promise(setImmediate);
  assert.equal(page.listenerCount('console'), 1, 'a fresh picture extended the inactivity timer');
  report({ submitted: 105, tick: 1001 }); // old picture, even though the simulation kept moving
  t.mock.timers.tick(1000);
  await failed;
  assert.equal(page.listenerCount('console'), 0);
});

test('a blocked observer still has the original combined sample, drain and protocol deadline', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const page = new EventEmitter();
  page.evaluate = () => new Promise(() => {});
  const failed = assert.rejects(watchVisualStability(page, { sampleMs: 1000, resolveMs: 2000 }),
    /exceeded its presentation and resolution budgets.*starting observer/);
  await Promise.resolve();
  t.mock.timers.tick(8000);
  await failed;
  assert.equal(page.listenerCount('console'), 0);
});

// Exercise the serialized browser callback against real Three objects and the production
// submission ledger. The 90 degree camera sees x = [-100,100] at the flight plane.
function stabilityScene(t) {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(90, 1, 1, 1000);
  camera.position.z = 100;
  camera.updateMatrixWorld();
  const origin = { x: 4096, z: -3200 };
  const render = { scene, camera, meshes: new Map(), worldSubmittedFrames: 1 };
  const state = { render, mode: 'flight', world: { frameOrigin: origin }, playerId: 1,
    entityList: [], entities: new Map() };
  const world = { meshRefs: [], radii: [], handleForEntityId: id => ({ slot: id }) };
  const SF = { state, registry: { get: () => ({ _presentationWorld: world }) } };
  globalThis.window = { location: new URL('../', import.meta.url), SF, innerWidth: 800, innerHeight: 800 };
  t.after(() => {
    for (const id of state.entities.keys()) noteBodyDrawn(id, false);
    delete globalThis.window;
    delete globalThis.requestAnimationFrame;
  });
  function ship(id, x, life = 1) {
    const root = new THREE.Group();
    const body = new THREE.Mesh(new THREE.SphereGeometry(2), new THREE.MeshBasicMaterial());
    body.userData.spacefacePartUrl = 'ships/wholeships/test.glb';
    root.add(body);
    root.position.x = x;
    root.userData.authoredAssetState = 'authored';
    root.userData.lod = { level: 'lod0' };
    render.meshes.get(id)?.removeFromParent();
    scene.add(root);
    root.updateMatrixWorld();
    render.meshes.set(id, root);
    world.meshRefs[id] = root;
    const entity = { id, type: 'ship', alive: true, data: { defId: 'mule' }, radius: 2,
      pos: { x: origin.x + x, z: origin.z }, mesh: root, occupantGeneration: life };
    state.entities.set(id, entity);
    state.entityList = [...state.entities.values()];
    noteBodyDrawn(id, true, life);
    return entity;
  }
  const player = ship(1, 0);
  function sample(update, resolveMs = 500) {
    globalThis.requestAnimationFrame = fn => setImmediate(() => {
      if (update?.(render.worldSubmittedFrames) !== false) render.worldSubmittedFrames++;
      fn();
    });
    return sampleVisualStability({ evaluate: (fn, args) => fn(args) }, {
      frames: 3, warmupFrames: 0, minInspectedFrames: 3, sampleMs: 1000,
      resolveMs, resolveFrameCap: 5, pendingGraceFrames: 1,
      playerLodSettleFrames: 0, playerReadableScreenRadiusPx: 80,
      authoredBodyProof: { minSurfaceCount: 1, minRadiusRatio: 0.2, minDiagonalRatio: 0.5 },
    });
  }
  return { player, ship, sample, world, render, state };
}

test('an expired sample with too few distinct pictures always fails', async t => {
  const { sample } = stabilityScene(t);
  let now = 0;
  t.mock.method(performance, 'now', () => now);
  await assert.rejects(sample(() => { now += 1001; return false; }), /Only 1\/3 fresh frames/);
});

test('a late arrival within grace cannot hide a stopped renderer while resolving', async t => {
  const { sample, ship } = stabilityScene(t);
  let now = 0;
  t.mock.method(performance, 'now', () => now);
  await assert.rejects(sample(frame => {
    if (frame === 2) ship(532, 10).mesh.userData.authoredAssetState = 'compiling-pipelines';
    if (frame === 3) { now += 30_001; return false; }
  }, 90_000), /No fresh presentation after 3 frames/);
});

test('the camera catches an overlapping hidden hull, excludes the departed one and never updates the scene', async t => {
  const { player, ship, sample, world } = stabilityScene(t);
  const root = player.mesh;
  const body = root.children[0];
  const mutated = () => assert.fail('observation must leave the presented frame alone');
  root.updateWorldMatrix = body.updateWorldMatrix = body.geometry.computeBoundingSphere = mutated;
  root.userData.authoredResolvingMarker = true; // a committed boundary can retain this flag
  const departed = ship(303, 120);
  const edge = ship(304, 105);
  departed.mesh.position.x = 0; // a frozen hidden pose, left behind after a rebase
  departed.mesh.updateMatrixWorld();
  world.radii[304] = 5;
  for (const entity of [departed, edge]) {
    entity.mesh.visible = false;
    noteBodyDrawn(entity.id, false);
  }
  const result = await sample();
  assert.deepEqual(result.failures.map(f => [f.ship.id, f.reason]),
    Array(3).fill([304, 'visible-ship-root-hidden']));
  const edgeRow = result.failures[0].ship;
  assert.equal(edgeRow.centerNdc[0], 1.05);
  assert.equal(edgeRow.depth, 100);
  assert.equal(edgeRow.viewRadius, 5);
  assert.equal(edgeRow.submitted, false);
  assert.equal(result.finalShips[0].visibleAuthoredBodySurfaceCount, 1);
  assert.equal(result.finalShips[0].submitted, true);
  assert.equal(body.geometry.boundingSphere, null);
});

test('an entering Drifter that fails preparation reports the terminal blank and only its own timeout', async t => {
  const { ship, sample, render, world } = stabilityScene(t);
  const drifter = ship(532, -132, 119);
  drifter.data.defId = 'ship_drifter';
  world.radii[532] = 10;
  const root = drifter.mesh;
  root.clear();
  Object.assign(root.userData, {
    authoredAssetState: 'compiling-pipelines', authoredResolvingMarker: true,
    authoredPreparePhase: 'preparing-pipelines:root=renderer-compile-chain;pendingPools=0',
  });
  const result = await sample(frame => {
    if (frame === 1) {
      root.position.x = -102.4;
      root.updateMatrixWorld();
    } else if (frame === 2) {
      root.userData.authoredAssetState = 'unavailable';
      root.userData.authoredFailureReason = 'admission-deadline';
      render.scene.userData.authoredUpgradeDiagnostics = { jobs: [
        { timeoutEvidence: { root: { uuid: root.uuid }, elapsedMs: 240005, preparePhase: 'pipeline',
          graphicsContext: { glContextLost: false, renderContextLost: false } } },
        { timeoutEvidence: { root: { uuid: 'other-root' }, elapsedMs: 1000 } },
      ] };
    }
  });
  assert.equal(result.offscreenPending[0].frames, 1);
  assert.deepEqual(result.failures.map(f => f.reason), [
    'ship-not-authored-during-flight', 'ship-missing-authored-body-surface',
    'visible-ship-has-no-renderable-meshes', 'ship-authored-body-radius-too-small',
    'ship-authored-body-bounds-too-small',
  ]);
  const failure = result.failures[0];
  assert.equal(failure.frame, 2);
  assert.equal(failure.ship.authoredFailureReason, 'admission-deadline');
  assert.deepEqual(failure.ship.admissionTimeout, {
    elapsedMs: 240005, preparePhase: 'pipeline', glContextLost: false, renderContextLost: false,
  });
});

test('offscreen admission is reported without holding the sample, visible placeholders and missing mounts must resolve', async t => {
  const { ship, sample, render } = stabilityScene(t);
  const pending = ship(276, 125, 36);
  const root = pending.mesh;
  root.userData.authoredAssetState = 'compiling-pipelines';
  root.userData.authoredPreparePhase = 'renderer-compile-chain';
  root.children[0].name = 'AuthoredResolvingMarkerHull';
  const offscreen = await sample();
  assert.equal(offscreen.ok, true);
  assert.equal(offscreen.sampledFrameCount, 3);
  assert.equal(offscreen.offscreenPending[0].frames, 3);
  assert.equal(offscreen.offscreenPending[0].authoredPreparePhase, 'renderer-compile-chain');
  root.position.x = 15;
  root.updateMatrixWorld();
  const missing = ship(730, -15);
  render.meshes.delete(missing.id); // stale entity.mesh is no longer bound
  noteBodyDrawn(missing.id, false);
  const visible = await sample();
  assert.equal(visible.sampledFrameCount, 5);
  assert.deepEqual(visible.failures.map(f => [f.reason, f.ship.id]),
    [['ship-never-resolved-past-window', 276], ['ship-never-resolved-past-window', 730]]);
  const [standIn, unmounted] = visible.failures;
  assert.equal(standIn.ship.visibleStandInCount, 1);
  assert.equal(standIn.ship.visibleRenderableCount, 0);
  assert.equal(standIn.ship.visibleAuthoredSurfaceCount, 0);
  assert.equal(unmounted.ship.centerNdc[0], -0.15);
  assert.equal(unmounted.detail.meshlessRelevantFrames, 5);
});

test('a previous occupant, a transparent hull and an invisible marker cannot supply current pixels', async t => {
  const { ship, sample } = stabilityScene(t);
  const stale = ship(303, 12, 8);
  noteBodyDrawn(stale.id, true, 7);
  const root = ship(304, 15).mesh;
  const body = root.children[0];
  const marker = body.clone();
  marker.name = 'AuthoredResolvingMarker';
  marker.visible = false;
  root.add(marker);
  body.material.transparent = true;
  body.material.opacity = 0;
  const result = await sample();
  assert.deepEqual(result.failures.slice(0, 2).map(f => f.reason),
    ['visible-ship-occupant-not-submitted', 'visible-ship-has-no-renderable-meshes']);
  for (const failure of result.failures) {
    assert.equal(failure.ship.visibleRenderableCount, 0);
    assert.equal(failure.ship.visibleStandInCount, 0);
  }
});

test('only a swap during one continuous occupant lifetime counts as a visual root change', async t => {
  const { ship, sample } = stabilityScene(t);
  ship(7, 10, 1);
  const result = await sample(() => ship(7, 10, 2));
  assert.deepEqual(result.trackedShips.filter(s => s.id === 7).map(s => s.generation), [1, 2]);
  assert.deepEqual(result.failures.map(f => [f.reason, f.frame]), [['mesh-root-changed', 2]]);
});

test('throttle redirects a capped strafe and rejects unpowered drift', () => {
  const before = { player: 1, frame: 25, tick: 4295, speed: 195.018, forward: 10, x: 1714, z: 722 };
  const after = { player: 1, frame: 54, tick: 6194, speed: 195, forward: 195, x: 7417, z: 369 };
  assert.ok(flightResponse('throttle', before, after));
  assert.equal(flightResponse('throttle', { ...before, forward: 195 }, after), false);
  assert.equal(flightResponse('throttle', before, { ...after, x: before.x, z: before.z }), false);
});

test('slow draws pace the worker and preserve submitted left and boost frames before the next poll', async t => {
  const player = { alive: true, id: 1, pos: { x: 701, z: 399 }, vel: { x: 0, z: 0 },
    rot: 1.583, bank: 0, angVel: 0, boost: { energy: 200 }, mesh: { userData: { hull: { rotation: { x: 0 } } } } };
  const state = { mode: 'flight', playerId: 1, tick: 2575, entities: new Map([[1, player]]),
    render: { worldSubmittedFrames: 12 } };
  const worker = {}, timeEffects = createTimeEffects(state), listeners = new Map();
  const on = (name, fn) => listeners.set(name, fn);
  const off = (name, fn) => { assert.equal(fn, listeners.get(name)); listeners.delete(name); };
  globalThis.window = { SF: { state, bus: { on, off }, timeEffects }, addEventListener: on, removeEventListener: off };
  let next, now = 0;
  globalThis.requestAnimationFrame = fn => { next = fn; return 1; };
  globalThis.cancelAnimationFrame = () => { next = null; };
  t.after(() => { delete globalThis.window; delete globalThis.requestAnimationFrame; delete globalThis.cancelAnimationFrame; });
  const pending = observeFlightControls();
  next(now);
  await Promise.resolve();
  state.render.worldSubmittedFrames++;
  next(now += 4000);
  const monitor = await pending;
  applyRemoteTimeEffectsSnapshot(worker, 'page', readLocalTimeEffectsSnapshot(state));
  const clock = new FixedStepClock();
  // Reproduce four seconds between draws, with the 60 Hz worker running independently.
  const draw = () => {
    for (let i = 0; i < 240; i++) {
      clock.accrue(1000 / 60, worker.timeScale);
      state.tick += clock.takeSteps().steps;
    }
    state.render.worldSubmittedFrames++;
    next(now += 4000);
  };
  const press = code => listeners.get('keydown')({ isTrusted: true, type: 'keydown', code });
  press('KeyA');
  player.rot -= 0.5;
  player.angVel = -5.52;
  player.bank = player.mesh.userData.hull.rotation.x = -0.058;
  draw();
  player.rot = -1.5674; // A late poll alone would wrap this left turn past pi.
  draw();
  const left = monitor.read();
  assert.ok(left.frames[0].tick - left.edge.before.tick <= 8);
  assert.ok(flightResponse('left', left.edge.before, left.frames[0]));
  assert.equal(flightResponse('left', left.edge.before, left.current), false);

  player.vel.x = 195;
  press('ShiftLeft');
  player.vel.x = 380;
  player.boost.energy = 148;
  listeners.get('ship:boostStart')({ shipId: 2 });
  draw();
  listeners.get('ship:boostStart')({ shipId: 1 });
  draw();
  player.vel.x = 0.03;
  player.boost.energy = 200;
  draw();
  const { edge, frames, current } = monitor.read();
  assert.equal(flightResponse('boost', edge.before, frames[0]), false, 'other pilot');
  assert.ok(flightResponse('boost', edge.before, frames[1]));
  assert.equal(flightResponse('boost', edge.before, current), false, 'already stopped');
  assert.equal(flightResponse('boost', edge.before, { ...frames[1], player: 2 }), false);
  // At the slow turn rate CI advanced only 65 ticks in 30s, still moving forward.
  player.rot = Math.PI / 2;
  player.vel.z = 215;
  press('KeyS');
  applyRemoteTimeEffectsSnapshot(worker, 'page', readLocalTimeEffectsSnapshot(state));
  player.vel.z = 28;
  draw();
  const reverse = monitor.read();
  assert.equal(reverse.current.tick - reverse.edge.before.tick, 30);
  assert.equal(flightResponse('reverse', reverse.edge.before, reverse.current), false);
  player.vel.z = -10;
  draw();
  const reversed = monitor.read().current;
  assert.ok(flightResponse('reverse', reverse.edge.before, reversed));
  assert.equal(flightResponse('reverse', reverse.edge.before, { ...reversed, frame: reverse.edge.before.frame }), false);
  timeEffects.set('pause', { scale: 0 });
  monitor.stop();
  assert.equal(next, null);
  assert.equal(listeners.size, 0);
  assert.equal(state.timeScale, 0);
  timeEffects.clear('pause');
  assert.equal(state.timeScale, 1);
});

test('mobile flight capture checks the visible CSS clip and the current submitted Adventure plan', async t => {
  const box = { left: 0, top: 0, right: 390, bottom: 844 };
  const canvas = { width: 780, height: 1688, checkVisibility: () => true, getBoundingClientRect: () => box };
  const loadSession = createLoadSession();
  const key = { generation: 5, arrival: 'home', contextEpoch: 2 };
  const requirement = createLoadRequirement(loadSession, { ...key, units: [{ id: 'leaf:1' }] });
  requirement.freeze();
  requirement.completeUnit('leaf:1', key);
  requirement.markAttached(key);
  requirement.noteGpuReceipt(key);
  const plan = { complete: true, firstPlayablePipelineSet: { complete: true } };
  const currentCounts = { programs: 10, geometries: 21 };
  const observation = { complete: true, draws: [{}], before: { currentCounts }, currentCounts };
  const picture = Object.assign(loadSession.picture, { plan, receipt: { plan }, firstDrawObservation: observation });
  loadSession.paint.firstPlayableFrameAt = 45;
  loadSession.veil.holdsSim = false;
  const state = { render: { loadSession, worldSubmittedFrames: 12, admissionRunGeneration: 5 },
    world: { currentSectorId: 'home' }, contextRestoreSeq: 2 };
  const registry = { get: () => ({
    _validateOpeningDraw(renderer, actual, firstDraw, counts) {
      assert.equal(actual, picture);
      assert.equal(firstDraw, observation);
      assert.deepEqual(counts.delta, { programs: 0, geometries: 0 });
      return { ok: true, missingProgramBindings: [], uncaptured: [] };
    },
  }) };
  globalThis.window = { innerWidth: 390, innerHeight: 844, SF: { state, registry } };
  globalThis.document = { getElementById: id => id === 'gl-canvas' && canvas };
  t.after(() => { delete globalThis.window; delete globalThis.document; });
  assert.equal((await readFlightFrame()).submitted, false, 'paint alone');
  requirement.noteSubmittedFrame({ ...key, frame: 3 });
  assert.equal((await readFlightFrame()).submitted, false, 'no validation');
  picture.diagnosticsDeferred = true;
  const frame = await readFlightFrame();
  assert.equal(frame.submitted, true);
  assert.equal(frame.pending, 0);
  assert.equal(frame.missingProgramBindings, 0);
  assert.equal(frame.uncaptured, 0);
  assert.equal(picture.validation, null, 'probe never publishes a result');
  picture.validation = { ok: false, missingProgramBindings: ['rail'], uncaptured: [] };
  const failed = await readFlightFrame();
  assert.equal(failed.submitted, false);
  assert.equal(failed.missingProgramBindings, 1);
  picture.validation = { ok: false, missingProgramBindings: [], uncaptured: ['geometries'],
    missingGeometryBufferIds: [1, 2, 3, 4], uncapturedGeometryBufferIds: [12] };
  const mesh = { type: 'Mesh', name: 'since recycled' };
  observation.draws = [{ geometryId: 12, object: mesh, root: 'Port', objectName: 'Signal', materialName: 'Lens' }];
  picture.firstDrawIdentity = { objects: new Map([[mesh, { geometry: { uuid: 'at-arm' } }]]) };
  const mismatch = await readFlightFrame();
  assert.equal(mismatch.geometryOwners[0].object, 'Signal');
  assert.equal(mismatch.geometryOwners[0].priorGeometry, 'at-arm');
  assert.equal(mismatch.geometryOwners[0].planned, false);
  assert.equal(mismatch.submitted, false);
  assert.deepEqual(mismatch.resourceGaps, {
    missingGeometryBufferIds: { count: 4, sample: ['1', '2', '3'] },
    uncapturedGeometryBufferIds: { count: 1, sample: ['12'] },
  });
  picture.validation = { ok: true };
  assert.equal((await readFlightFrame()).submitted, false, 'no binding census');
  picture.validation = { ok: true, missingProgramBindings: [], uncaptured: [] };
  assert.equal((await readFlightFrame()).submitted, true);
  observation.complete = false;
  assert.equal((await readFlightFrame()).reason, 'missing-first-draw-observation');
  observation.complete = true;
  state.contextRestoreSeq++;
  assert.equal((await readFlightFrame()).settled, false, 'previous context');
  assert.deepEqual(frame.clip, { x: 0, y: 0, width: 390, height: 844 });
  box.left = 390;
  box.right = 780;
  await assert.rejects(readFlightFrame, /outside viewport/);
  canvas.checkVisibility = () => false;
  await assert.rejects(readFlightFrame, /must be visible/);
});

test('flight capture clips the presented mobile surface and propagates compositor failures', async () => {
  const clip = { x: 0, y: 0, width: 390, height: 844 };
  let detached = 0;
  const session = {
    async send(method, options) {
      assert.equal(method, 'Page.captureScreenshot');
      assert.deepEqual(options.clip, { ...clip, scale: 1 });
      assert.equal(options.fromSurface, true);
      assert.equal(options.captureBeyondViewport, false);
      return { data: 'AQID' };
    },
    async detach() { detached++; },
  };
  const page = { context: () => ({ newCDPSession: async () => session }) };
  assert.deepEqual(await captureFlightCanvas(page, clip), Buffer.from([1, 2, 3]));
  session.send = async () => { throw new Error('surface lost'); };
  await assert.rejects(captureFlightCanvas(page, clip), /surface lost/);
  assert.equal(detached, 2);
});

test('stability measures the actual packet occupant once and requires packet-only ships to draw', async t => {
  const { ship, sample, state, render } = stabilityScene(t);
  const current = ship(307, 20, 226);
  const independent = ship(308, -20, 227);
  const previous = { ...current, occupantGeneration: 68 };
  state.entities.set(307, previous);
  state.entityList = [state.entities.get(1), previous];
  const entities = new Map([[307, current], [308, independent]]);
  render.combatActors = { active: true, entities, owns: (id, life) => entities.get(id)?.occupantGeneration === life };
  current.mesh.userData.presentationOccupantGeneration = 226;
  const result = await sample();
  assert.ok(result.ok);
  assert.deepEqual(result.finalShips.map(s => [s.id, s.generation]), [[1, 1], [307, 226], [308, 227]]);
  current.mesh.userData.presentationOccupantGeneration = 68;
  noteBodyDrawn(308, false);
  const lost = await sample();
  assert.deepEqual(lost.failures.slice(0, 2).map(f => [f.ship.id, f.reason]), [
    [307, 'visible-ship-occupant-not-submitted'], [308, 'visible-ship-occupant-not-submitted'],
  ]);
  assert.equal(lost.failures[0].detail.boundLife, 68);
});
