import { getLoadSession } from '../src/core/loadSession.js';
import { observeBootWork, createBootWorkMeter } from '../src/core/bootWork.js';
import { createOpeningLoadingAdmission } from '../src/render/pipelineReadiness.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { render, enqueueMissingMeshBuildsSteps } from '../src/render/renderer.js';
import { prepareOpeningActors, stageOpeningMeshes } from '../src/render/openingAdmission.js';
import { recordOpeningDraws, unlinkedActorSubjects } from '../src/render/runtime/openingAdmissionPlanning.js';

function flight() {
  const scene = {};
  const actors = [1, 2, 3].map(id => ({ id, type: 'ship', occupantGeneration: 7 }));
  const live = new Map(actors.map(a => [a.id, a]));
  const meshes = new Map(actors.map(a => [a.id, {
    id: a.id, parent: scene, userData: {
      presentationEntityId: a.id, presentationOccupantGeneration: 7,
      authoredAssetState: 'authored-prepared',
    },
  }]));
  const events = [];
  const options = {
    width: 2, scene, meshes, active: () => true, requiresExactLife: () => true,
    resolve: id => live.get(id), retryable: state => state === 'retry',
    yieldToBrowser: async () => {},
    admit(root, opts) {
      assert.ok(opts.strict && opts.urgent && opts.openingRequired && opts.isActive());
      events.push('touch' + root.id);
    },
    publish(root) { events.push('show' + root.id); return true; },
  };
  return { actors, live, options, events };
}

test('opening overlaps independent requests but touches and publishes in roster order', async t => {
  const { actors, options, events } = flight();
  const meter = createBootWorkMeter();
  options.opening = {};
  options.renderer = {};
  t.after(observeBootWork(receipt => { if (receipt.owner === options.renderer) meter.accept(receipt); }));
  const admit = options.admit;
  options.admit = (root, opts) => {
    opts.onPreparationLeg('residency');
    assert.equal(options.opening.currentActor.leg, 'residency');
    assert.equal(meter.pending().completed, actors.length + root.id - 1);
    return admit(root, opts);
  };
  let release, reachedThird;
  const first = new Promise(resolve => { release = resolve; });
  const third = new Promise(resolve => { reachedThird = resolve; });
  options.request = async root => {
    events.push('start' + root.id);
    if (root.id === 1) await first;
    if (root.id === 3) reachedThird();
  };
  const ready = prepareOpeningActors(actors, options);
  await Promise.resolve();
  assert.deepEqual(events, ['start1', 'start2']);
  await third;
  assert.deepEqual(events, ['start1', 'start2', 'start3'],
    'a free decoder starts the third ship while the first remains blocked');
  assert.deepEqual(options.opening.currentActor, { id: 1, type: 'ship', leg: 'model' });
  assert.equal(meter.pending().completed, 1, 'the second model counts before the first hull unblocks or third finishes');
  release();
  await ready;
  assert.equal(options.opening.currentActor, null);
  assert.equal(meter.pending(), null);
  assert.equal(meter.sequence, 6);
  assert.deepEqual(events, ['start1', 'start2', 'start3', 'touch1', 'show1', 'touch2', 'show2', 'touch3', 'show3']);
});

test('an already-mounted traffic hull keeps its own draw but shares only unchanged immutable programs', async () => {
  const { actors, options } = flight();
  const first = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
  const twin = first.clone();
  const touched = [], requested = [];
  const stamps = new WeakMap();
  options.meshes.get(1).userData.authoredAssetState = 'authored';
  options.request = root => requested.push(root.id);
  options.admit = (root, { actorPrograms }) => {
    touched.push(root.id);
    if (root.id === 1) recordOpeningDraws(first, new Set([first.uuid]), stamps, 'context', actorPrograms);
    if (root.id === 2) {
      assert.equal(stamps.has(twin), false);
      assert.deepEqual(unlinkedActorSubjects([twin], actorPrograms, 'context'), []);
      assert.deepEqual(unlinkedActorSubjects([twin], actorPrograms, 'restored'), [twin]);
      twin.material.needsUpdate = true;
      assert.deepEqual(unlinkedActorSubjects([twin], actorPrograms, 'context'), [twin]);
    }
  };
  await prepareOpeningActors(actors, options);
  assert.deepEqual(requested, [2, 3]);
  assert.deepEqual(touched, [1, 2, 3]);
});

test('a pooled actor awaiting its decoder slot cannot adopt a new occupant', async () => {
  const { actors, options, events } = flight();
  options.width = 1;
  options.request = () => {};
  const work = prepareOpeningActors(actors, options);
  actors[1].occupantGeneration++;
  options.meshes.get(2).userData.presentationOccupantGeneration++;
  await work;
  assert.deepEqual(events, ['touch1', 'show1', 'touch3', 'show3']);
});

test('a replacement cannot inherit the old actor ticket while another model loads', async () => {
  const { actors, live, options, events } = flight();
  let owns;
  options.request = (root, opts) => { if (root.id === 2) owns = opts.isResidencyOwnerActive; };
  const ready = prepareOpeningActors(actors, options);
  live.set(2, { ...actors[1], occupantGeneration: 8 });
  assert.equal(owns(), false);
  await ready;
  assert.deepEqual(events, ['touch1', 'show1', 'touch3', 'show3']);
});

test('an unavailable actor cancels lookahead even when the next request also rejects', async () => {
  const { actors, options, events } = flight();
  let owns;
  options.request = async (root, opts) => {
    if (root.id === 1) { root.userData.authoredAssetState = 'missing'; return { status: 'bad hull' }; }
    owns = opts.isResidencyOwnerActive;
    throw new Error('later request');
  };
  options.opening = {};
  await assert.rejects(prepareOpeningActors(actors, options), /actor 1 .*missing, bad hull.*opening ship 1, model/);
  assert.equal(options.opening.currentActor, null);
  assert.equal(owns(), false);
  assert.deepEqual(events, []);
});

test('mobile requests one at a time and the original owner can retry once', async () => {
  const { actors, options, events } = flight();
  options.width = 1;
  let first = true;
  options.request = root => {
    events.push('start' + root.id);
    root.userData.authoredAssetState = first ? 'retry' : 'authored-prepared';
    first = false;
  };
  await prepareOpeningActors(actors, options);
  assert.deepEqual(events.slice(0, 5), ['start1', 'start1', 'touch1', 'show1', 'start2']);
});

test('opening mesh drain crosses queued traffic without consuming the later flight queue', async () => {
  const entities = new Map();
  const state = { mode: 'loading', simTime: 0, entities, entityList: [], render: {} };
  const built = [];
  const queue = [7, 1, 8, 2];
  for (const id of [...queue, 3]) {
    const ship = { id, type: 'ship', alive: true, pos: { x: id, z: 0 }, rot: 0, radius: 6, data: {} };
    state.entityList.push(ship);
    entities.set(id, ship);
  }
  const owner = {
    state, scene: new THREE.Scene(), _meshBuildQueue: queue, _meshBuildQueueHead: 0,
    _meshBuildQueuedIds: new Set(queue), _meshes: new Map(), _meshesVersion: 0,
    _frameMembrane: { toLocal: pos => pos }, _syncShadowCasterPolicyChecked() {},
    _bindPresentationMesh() {}, _drainMeshBuildQueueSteps: render._drainMeshBuildQueueSteps,
    vf: { build(e) {
      built.push(e.id);
      // The ordinary streaming pass can reprioritize its next row between builds.
      if (built.length === 1) {
        owner._meshBuildQueue.splice(owner._meshBuildQueueHead, 0, 99);
        owner._meshBuildQueuedIds.add(99);
      }
      return new THREE.Group();
    } },
  };
  const ids = new Set([1, 2, 3]);
  getLoadSession(owner).opening.loadingAdmission = createOpeningLoadingAdmission({
    entities: state.entityList, isRequired: e => ids.has(e.id),
  });
  await stageOpeningMeshes(owner, [...ids].map(id => entities.get(id)), ids,
    enqueueMissingMeshBuildsSteps, () => {}, async () => {});
  assert.deepEqual(built, [1, 2, 3]);
  for (const id of ids) assert.equal(entities.get(id).view.root.parent, owner.scene);
  assert.deepEqual(owner._meshBuildQueue.slice(owner._meshBuildQueueHead), [99, 7, 8]);
  assert.deepEqual([...owner._meshBuildQueuedIds], [7, 8, 99]);
});
