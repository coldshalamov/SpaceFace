import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { createVisualFactory } from '../src/render/visualFactory.js';
import { render } from '../src/render/renderer.js';

function queue(entity, vf) {
  const state = { mode: 'flight', simTime: 1, entities: new Map([[entity.id, entity]]), entityList: [entity], render: {} };
  const owner = {
    state, vf, scene: new THREE.Scene(), _meshes: new Map(), _meshesVersion: 0, _initialMeshReconcileComplete: true,
    _meshBuildLateSkips: 0, _meshBuildQueue: [], _meshBuildQueueHead: 0, _meshBuildQueuedIds: new Set(),
    _frameMembrane: { toLocal: (pos, out) => Object.assign(out, pos) }, _bindPresentationMesh() {},
  };
  const drain = () => {
    state.simTime += 5;
    owner._meshBuildQueue.push(entity.id);
    render._drainMeshBuildQueue.call(owner, Infinity);
    return owner._meshes.get(entity.id);
  };
  return { drain };
}

// The factory reads the radius inside its builder, so a bad read is a real builder throw.
function payloadThatFails(times, id) {
  const factory = createVisualFactory();
  let builds = 0;
  let failing = false;
  const entity = { id, type: 'payload', alive: true, pos: { x: 0, z: 0 }, rot: 0, data: {},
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
  const { entity, vf } = payloadThatFails(1, 71);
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
  const { entity, vf, builds } = payloadThatFails(Infinity, 72);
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
