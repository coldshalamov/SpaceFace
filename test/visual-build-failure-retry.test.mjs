import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { createVisualFactory } from '../src/render/visualFactory.js';
import { stageOpeningMeshes } from '../src/render/openingAdmission.js';
import { waitForOpeningCompositionSettled } from '../src/render/partsLibrary.js';
import { enqueueMissingMeshBuildsSteps, render } from '../src/render/renderer.js';

function queue(entity, vf) {
  const state = { mode: 'flight', simTime: 1, entities: new Map([[entity.id, entity]]), entityList: [entity], render: {} };
  const owner = {
    state, vf, scene: new THREE.Scene(), _meshes: new Map(), _meshesVersion: 0, _initialMeshReconcileComplete: true,
    _meshBuildLateSkips: 0, _meshBuildQueue: [], _meshBuildQueueHead: 0, _meshBuildQueuedIds: new Set(),
    _frameMembrane: { toLocal: (pos, out) => Object.assign(out, pos) }, _bindPresentationMesh() {},
    _drainMeshBuildQueueSteps: render._drainMeshBuildQueueSteps,
  };
  const drain = () => {
    state.simTime += 5;
    owner._meshBuildQueue.push(entity.id);
    render._drainMeshBuildQueue.call(owner, Infinity);
    return owner._meshes.get(entity.id);
  };
  return { drain, owner };
}

// The factory reads the radius inside its builder, so a bad read is a real builder throw.
function bodyThatFails(times, id, type = 'payload') {
  const factory = createVisualFactory();
  let builds = 0;
  let failing = false;
  const entity = { id, type, alive: true, pos: { x: 0, z: 0 }, rot: 0, data: {},
    activity: { presentationTier: 'R0_GLASS' },
    get radius() {
      if (failing) throw new Error('bad part');
      return 6;
    } };
  // Only the builder sees the fault. The queue's own checks read the radius too.
  const vf = { build(e) {
    failing = ++builds <= times;
    try { return factory.build(e); } finally { failing = false; }
  } };
  return { entity, vf, builds: () => builds };
}

test('a builder that throws once is logged, retried and ends drawn', t => {
  const warn = t.mock.method(console, 'warn', () => {});
  const { entity, vf } = bodyThatFails(1, 71);
  const { drain } = queue(entity, vf);
  assert.equal(drain(), undefined, 'a failed try mounts nothing');
  assert.equal(warn.mock.callCount(), 1);
  assert.match(warn.mock.calls[0].arguments[0], /build failed/);
  assert.equal(warn.mock.calls[0].arguments[1].type, 'payload');
  const mesh = drain();
  assert.equal(mesh.visible, true);
  assert.notEqual(mesh.userData.visualBuildFailed, true);
  assert.equal(warn.mock.callCount(), 1);
});

test('a builder that always throws gives up after three tries and still releases loading', t => {
  const warn = t.mock.method(console, 'warn', () => {});
  const { entity, vf, builds } = bodyThatFails(Infinity, 72);
  const { drain } = queue(entity, vf);
  assert.equal(drain(), undefined);
  assert.equal(drain(), undefined);
  const mesh = drain();
  assert.equal(mesh.visible, false);
  assert.equal(mesh.userData.authoredAssetState, 'unavailable');
  assert.ok(warn.mock.calls.some(call => /failed permanently/.test(call.arguments[0])));
  drain();
  assert.equal(builds(), 3);
});

test('an entity no builder matches is reported once and not retried', t => {
  const warn = t.mock.method(console, 'warn', () => {});
  const entity = { id: 73, type: 'prop', alive: true, radius: 6, pos: { x: 0, z: 0 }, rot: 0,
    data: { nobodyDrawsThis: true }, activity: { presentationTier: 'R0_GLASS' } };
  const { drain } = queue(entity, createVisualFactory());
  const mesh = drain();
  assert.equal(mesh.userData.visualBuildFailed, true);
  assert.equal(drain(), mesh);
  assert.equal(warn.mock.callCount(), 1);
  assert.deepEqual(warn.mock.calls[0].arguments[1].data, ['nobodyDrawsThis']);
});

// Nothing polls for a missing body behind the loading shell, and the launch is refused while one
// that belongs to the opening picture has no root.
async function stageBehindShell(entity, vf) {
  const { owner } = queue(entity, vf);
  const { state } = owner;
  const player = { id: 1, type: 'ship', alive: true, isPlayer: true, pos: { x: 0, z: 0 }, data: {},
    mesh: { userData: { authoredAssetState: 'authored' } } };
  Object.assign(state, { mode: 'loading', playerId: 1, entityList: [player, entity] });
  state.entities.set(1, player);
  owner._bindPresentationMesh = (e, mesh) => { e.mesh = mesh; };
  await stageOpeningMeshes(owner, [entity], new Set([entity.id]), enqueueMissingMeshBuildsSteps, () => {}, async () => {});
  return owner;
}

test('a wreck that never builds beside the start does not hold the launch', async t => {
  t.mock.method(console, 'warn', () => {});
  const { entity, vf, builds } = bodyThatFails(Infinity, 74, 'wreck');
  const owner = await stageBehindShell(entity, vf);
  const opening = await waitForOpeningCompositionSettled(owner.state, {
    request: () => ({ requested: 0, ids: [] }), pump() {}, yieldToMain: async () => {}, meshes: owner._meshes,
  });
  assert.equal(opening.settled, true, `${opening.reason} ${opening.statuses}`);
  assert.equal(builds(), 3);
  assert.equal(owner._meshes.get(entity.id).visible, false);
});

test('a wreck whose builder throws once while loading is drawn in the opening picture', async t => {
  t.mock.method(console, 'warn', () => {});
  const { entity, vf, builds } = bodyThatFails(1, 75, 'wreck');
  const owner = await stageBehindShell(entity, vf);
  const mesh = owner._meshes.get(entity.id);
  assert.ok(mesh, 'the body has a root');
  assert.equal(builds(), 2);
  assert.notEqual(mesh.userData.visualBuildFailed, true);
});
