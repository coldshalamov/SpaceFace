import assert from 'node:assert/strict';
import test from 'node:test';
import { createChaseCamera } from '../src/render/camera.js';
import { DEFAULT_ZOOM } from '../src/render/tabletopPolicy.js';
import { createPictureChaseCamera } from '../src/render/worker/pictureChaseCamera.js';

const viewport = { width: 1000, height: 700 };
const origin = { x: 8_000_000, z: -4_000_000 };
const settings = { video: { fov: 57, chaseClose: false } };
const dt = 1 / 60;

function sample() {
  const player = {
    id: 7, isPlayer: true, alive: true, worldEpoch: 3, occupantGeneration: 2, birthTick: 1,
    type: 'ship', team: 1, pos: { x: origin.x + 13, z: origin.z - 12 }, vel: { x: 80, z: -35 },
    bank: 0.14,
  };
  return {
    observation: { playerId: 7, epoch: 3, sequence: 4, coverageTick: 120, resolvedInputSequence: 8 },
    actors: { active: true, epoch: 3, coverageTick: 120, byId: new Map([[7, player]]), entities: [player] },
    line: { managed: true, tether: null },
  };
}

test('committed player anchor uses the same chase projection and preserves smooth state during a local rebase', () => {
  const snapshot = sample();
  const workerCamera = createPictureChaseCamera({ viewport, frameOrigin: origin, settings });
  const state = {
    playerId: 7, entities: snapshot.actors.byId, entityList: snapshot.actors.entities,
    world: { frameOrigin: origin }, camera: { zoom: DEFAULT_ZOOM, tilt: 60, lerp: 6 }, settings,
  };
  const chase = createChaseCamera(state, { innerWidth: viewport.width, innerHeight: viewport.height });
  for (let index = 0; index < 10; index++) {
    assert.equal(workerCamera.update(snapshot, { dt }), true);
    chase.follow(dt, 1, { x: 13, z: -12 });
  }
  assert.deepEqual(workerCamera.camera.position.toArray(), chase.obj.position.toArray());
  assert.deepEqual(workerCamera.camera.quaternion.toArray(), chase.obj.quaternion.toArray());
  assert.deepEqual(workerCamera.camera.projectionMatrix.elements, chase.obj.projectionMatrix.elements);
  const nextOrigin = { x: origin.x + 200, z: origin.z - 100 };
  assert.equal(workerCamera.update(snapshot, { dt, origin: nextOrigin, originSequence: 1 }), true);
  state.world.frameOrigin = nextOrigin;
  chase.reprojectFrame(-200, 100);
  chase.follow(dt, 1, { x: -187, z: 88 });
  assert.deepEqual(workerCamera.camera.position.toArray(), chase.obj.position.toArray());
  assert.deepEqual(workerCamera.camera.quaternion.toArray(), chase.obj.quaternion.toArray());
  assert.equal(workerCamera.revision, 11);
  assert.deepEqual(workerCamera.capability, { aimAndManualIntent: false, playerLine: true, scriptedCamera: false });
});

test('rejects unpaired camera intent and uses matching world aim plus field pan and zoom', () => {
  const snapshot = sample();
  const baseline = createPictureChaseCamera({ viewport, frameOrigin: origin, settings });
  const camera = createPictureChaseCamera({ viewport, frameOrigin: origin, settings });
  const intent = {
    resolvedInputSequence: 7, aimWorld: { x: origin.x + 120, z: origin.z },
    zoom: 190, fieldBuild: { active: true, x: 20, z: 10, zoomMult: 2 },
  };
  assert.equal(camera.update(snapshot, { dt, intent }), false);
  assert.equal(camera.revision, 0);
  intent.resolvedInputSequence = 8;
  assert.equal(camera.update(snapshot, { dt, intent }), true);
  assert.equal(baseline.update(snapshot, { dt }), true);
  assert.notDeepEqual(camera.camera.matrixWorld.elements, baseline.camera.matrixWorld.elements);
  assert.equal(camera.capability.aimAndManualIntent, true);
  snapshot.actors.byId.clear();
  assert.equal(camera.update(snapshot, { dt, intent }), false);
  assert.equal(camera.revision, 1);
});
