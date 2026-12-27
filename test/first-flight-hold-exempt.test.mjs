import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import { createSimulation } from '../src/core/sim.js';
import { notePacedFrameSpend, PACED_FRAME_BUDGET_MS } from '../src/render/decodeTasks.js';
import { render, serviceRenderMeshResidency } from '../src/render/renderer.js';
import { insertAsteroidFieldRock } from '../src/world/asteroidField.js';
import { stageLoadSession } from '../src/core/loadSession.js';
import { getLoadSession } from '../src/core/loadSession.js';

test('the gate arrival prioritizes the target and nearby solids without draining distant dressing', () => {
  const entities = new Map();
  const add = (id, type, x, radius, data = {}) => entities.set(id,
    { id, type, alive: true, collides: type !== 'fx', pos: { x, z: 0 }, radius, data });
  add(1, 'ship', 0, 10);
  add(2, 'payload', 825, 120, { worldRecordNamed: true });
  add(3, 'ship', 910, 20, { worldRecordNamed: true });
  add(4, 'ship', 4000, 28);
  add(5, 'asteroid', 225, 12);
  add(6, 'ship', 1020, 14);
  const prior = [];
  for (let id = 10; id <= 300; id++) { add(id, 'fx', 9000, 9); prior.push(id); }
  const queue = [4, ...prior, 2, 3, 5, 6];
  const owner = {
    state: { entities, mode: 'flight', run: { kind: 'adventure' }, playerId: 1, player: { targetId: 6 },
      world: {}, render: {}, camera: { zoom: 144 } },
    _meshBuildQueue: queue, _meshBuildQueueHead: 0, _meshBuildQueuedIds: new Set(queue),
    _activityFrame: { renderGlassIds: new Set([...prior, 2, 3, 5]) },
    _holdExemptRepartition: true,
    _drainProtectedFirstFlightBuildsSteps: render._drainProtectedFirstFlightBuildsSteps,
    _drainMeshBuildQueue(count) {
      assert.equal(count, 8);
      assert.deepEqual(queue, [6, 5, 2, 3, ...prior, 4]);
      return 0;
    },
  };
  render._drainProtectedFirstFlightBuilds.call(owner);
  assert.equal(owner._holdExemptRemaining, prior.length + 4);
});

test('first-flight hold enqueues the rescue set and on-glass rows instead of starving them', () => {
  // Live-confirmed: the rescue rock spawned at flight start sat meshless until the hold
  // released at +20 s, because reconcile/poll never run under the hold and the build queue
  // stayed empty, so the protected drain no-opped. The hold must queue its exempt set first.
  const player = {
    id: 1, type: 'ship', alive: true, isPlayer: true,
    pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, radius: 8, data: {},
  };
  const rescueRock = {
    id: 2, type: 'asteroid', alive: true,
    pos: { x: 90, z: 0 }, vel: { x: 0, z: 0 }, radius: 18,
    data: { rescue: true, typeId: 'ast_rescue_rock' },
  };
  const glassShip = {
    id: 3, type: 'ship', alive: true,
    pos: { x: 60, z: 0 }, vel: { x: 0, z: 0 }, radius: 12,
    data: { defId: 'ship_wasp' },
  };
  const farShip = {
    id: 4, type: 'ship', alive: true,
    pos: { x: 3000, z: 0 }, vel: { x: 0, z: 0 }, radius: 12,
    data: { defId: 'ship_wasp' },
  };
  const entities = new Map([[1, player], [2, rescueRock], [3, glassShip], [4, farShip]]);
  const state = {
    mode: 'flight',
    playerId: 1,
    simTime: 5,
    tick: 300,
    entities,
    entityList: [player, rescueRock, glassShip, farShip],
    camera: { zoom: 144 },
    settings: { video: { fov: 50 } },
    player: {},
    world: {},
    render: {},
  };
  let drained = 0;
  const owner = stageLoadSession({
    state,
    _activityFrame: { renderGlassIds: [3], renderRunwayIds: [] },
    _meshes: new Map(),
    _meshBuildQueuedIds: new Set(),
    _meshBuildQueue: [],
    _meshBuildQueueHead: 0,
    _renderResidencyPollS: 0,
    _sectorHandoffStreamHoldS: 0,
    _meshReconcileDirty: true,
    'holds.deferMeshStreaming': false,
    // 4c4cfbce11 removed the implicit +20 s stamp: production sector-enter now
    // stamps firstFlightResidencyUntil explicitly, so the fixture does the same.
    'holds.firstFlightResidencyUntil': 20,
    // 8e574707d8 staged the reconcile sweep: fixture owners without the staged twin
    // keep the atomic reconcileMeshes call, which clears the dirty flag it consumed.
    reconcileMeshes() { this._meshReconcileDirty = false; },
    _drainProtectedFirstFlightBuilds() { drained += 1; return 0; },
  });
  // The exempt collect is sliced across beats now — one call can spend its slice on the
  // warm/collect walk and commit the enqueue on a later beat, which is exactly how a slow
  // frame behaves live. Drive the service a bounded few beats like consecutive hold frames.
  let verdict = null;
  for (let i = 0; i < 8 && !(owner._meshBuildQueuedIds.has(2) && owner._meshBuildQueuedIds.has(3)); i++) {
    verdict = serviceRenderMeshResidency(owner, 0.5);
  }
  assert.equal(verdict, 'held-first-flight');
  assert.equal(owner._meshReconcileDirty, false);
  assert.equal(drained >= 1, true);
  assert.ok(owner._meshBuildQueuedIds.has(2), 'rescue rock queued under the hold');
  assert.ok(owner._meshBuildQueuedIds.has(3), 'on-glass ship queued under the hold');
  assert.equal(owner._meshBuildQueuedIds.has(4), false, 'distant ship keeps the hold');
});

function heldFieldFixture(hasVisibleRock) {
  const sim = createSimulation({ systems: [] });
  const { state } = sim;
  state.mode = 'flight'; state.simTime = 12; state.run = { kind: 'adventure' };
  Object.assign(state.camera, { liveZoom: 144, fov: 50, tilt: 60, focus: { x: 0, z: 0 } });
  const camera = new THREE.PerspectiveCamera(50, 16 / 9, .1, 14000);
  camera.position.set(0, 72 * Math.sqrt(3), -72);
  camera.lookAt(0, 0, 0); camera.updateMatrixWorld();
  state.render = stageLoadSession({ 'paint.firstPlayableFrameAt': 1, 'holds.firstFlightResidencyUntil': 20, camera });
  state.playerId = sim.spawn({ type: 'ship', isPlayer: true, radius: 8, pos: { x: 0, z: 0 } }).id;
  const rockAt = (x, z) => insertAsteroidFieldRock(state, {
    pos: { x, z }, radius: 18, data: { typeId: 'ast_metallic' },
  });
  const visible = hasVisibleRock ? rockAt(60, 25) : null;
  const outside = rockAt(-110, -100);
  const frustum = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4()
    .multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
  assert(frustum.containsPoint(new THREE.Vector3(60, 0, 25)));
  assert(!frustum.intersectsSphere(new THREE.Sphere(new THREE.Vector3(-110, 0, -100), 18)));
  const owner = {
    state, scene: new THREE.Scene(), _initialMeshReconcileComplete: true,
    _meshBuildQueue: [], _meshBuildQueueHead: 0, _meshBuildQueuedIds: new Set(),
    _meshes: new Map([[state.playerId, new THREE.Group()]]), _meshesVersion: 0,
    _holdExemptCollectS: .09, _streamCensusS: 1,
    _drainProtectedFirstFlightBuildsSteps: render._drainProtectedFirstFlightBuildsSteps,
    _drainMeshBuildQueueSteps: render._drainMeshBuildQueueSteps,
    _bindPresentationMesh: render._bindPresentationMesh,
    _frameMembrane: { toLocal: (pos, out) => Object.assign(out, pos) },
    vf: { build: () => new THREE.Group() },
  };
  return { sim, owner, visible, outside };
}

test('Adventure opening control window pre-empts the first-flight mesh tail', () => {
  const { sim, owner } = heldFieldFixture(true);
  try {
    const now = performance.now();
    getLoadSession(owner.state.render).paint.firstPlayableFrameAt = now - 100;
    owner.state.render.adventureOpeningControlWindow = true;
    owner.state.input = { keys: {}, _activitySeq: 1 };
    getLoadSession(owner.state.render).paint.firstPlayableFrameAt = Number.NaN;
    assert.notEqual(serviceRenderMeshResidency(owner, 1 / 60), 'held-opening-control',
      'the control window must not block the exact opening cooks before first paint');
    owner.state.render.adventureOpeningControlWindow = true;
    getLoadSession(owner.state.render).paint.firstPlayableFrameAt = now - 100;
    assert.equal(serviceRenderMeshResidency(owner, 1 / 60), 'held-opening-control');
    assert.equal(owner._meshBuildQueue.length, 0, 'the control window does not even collect the tail');
    owner.state.render.adventureOpeningFirstHelmInputAt = now - 600;
    assert.equal(serviceRenderMeshResidency(owner, 1 / 60), 'held-first-flight');
    assert.equal(owner.state.render.adventureOpeningControlWindow, false);
  } finally {
    sim.dispose();
  }
});

test('first-flight hold services only visible dormant rocks between beats when the paced budget has room', (t) => {
  let now = performance.now();
  t.mock.method(performance, 'now', () => now);
  try {
    for (const hasVisibleRock of [true, false]) {
      const { sim, owner, visible, outside } = heldFieldFixture(hasVisibleRock);
      try {
        for (const budgetExhausted of [true, false]) {
          now += 16;
          notePacedFrameSpend(budgetExhausted ? PACED_FRAME_BUDGET_MS : 0);
          assert.equal(serviceRenderMeshResidency(owner, 1 / 60), 'held-first-flight');
          assert(owner._holdExemptCollectS > 0, 'the full collection has not reached its beat');
          const expectedBuilt = hasVisibleRock && !budgetExhausted;
          assert.equal(owner._meshes.size, 1 + Number(expectedBuilt));
          assert.equal(owner._meshBuildQueuedIds.size, 0, 'the early seat queues no other work');
          if (visible) {
            assert.equal(owner._meshes.has(visible.id), expectedBuilt);
            assert(!owner.state.entities.has(visible.id), 'the rock remains a dormant authority row');
          }
          assert(!owner._meshes.has(outside.id), 'off-camera rocks await the normal collection');
        }
      } finally { sim.dispose(); }
    }
  } finally {
    now += 16;
    notePacedFrameSpend(0);
  }
});

test('protected first-flight drain caps to the ordinary runtime mesh budget', async () => {
  const { readFile } = await import('node:fs/promises');
  const renderer = await readFile(new URL('../src/render/renderer.js', import.meta.url), 'utf8');
  assert.match(
    renderer,
    /_drainMeshBuildQueue\(Math\.min\(hoistedLeft, RUNTIME_MESH_BUILD_BUDGET\)\)/,
    'hold-exempt drain must not build an unbounded exempt cohort in one frame',
  );
});

test('a course can start its packet gate in the opening hold while it is still metadata only', (t) => {
  const { sim, owner } = heldFieldFixture(false);
  const { state } = owner;
  owner._syncShadowCasterPolicyChecked = () => null;
  let now = performance.now();
  t.mock.method(performance, 'now', () => now);
  try {
    const gate = { id: 164, type: 'station', alive: true, collides: true, radius: 32,
      worldEpoch: 1, occupantGeneration: 8, pos: { x: 4380, z: 110 }, rot: 0,
      activity: { presentationTier: 'R2_METADATA' }, data: { isGate: true, gateTo: 'sector_ceres_belt' } };
    state.render.combatActors = { active: true, epoch: 1, entities: new Map([[gate.id, gate]]),
      owns: (id, life) => id === gate.id && life === gate.occupantGeneration };
    state.render.lastPresentDtMs = 300;
    state.nav = { autopilot: { active: true, targetEntityId: gate.id } };
    assert.equal(state.entities.has(gate.id), false, 'the packet has no structural mesh candidate');
    for (let i = 0; i < 24 && !owner._meshes.has(gate.id); i++) {
      now += 30;
      notePacedFrameSpend(0);
      assert.equal(serviceRenderMeshResidency(owner, 1 / 30), 'held-first-flight');
    }
    assert.ok(owner._meshes.has(gate.id), 'the normal bounded drain can build this approach on a busy host');
  } finally {
    now += 30;
    notePacedFrameSpend(0);
    sim.dispose();
  }
});
