import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { classifyEntityViewBand, ENTITY_VIEW_BAND, shouldRunEntityClosures } from '../src/render/entityViewSyncBand.js';
import { createPresentationWorld } from '../src/render/presentationWorld.js';
import { createPresentationQueries } from '../src/render/presentationQueries.js';
import { createDisplaySample } from '../src/render/snapshotFence.js';
import { createRenderEntityFrame } from '../src/render/renderEntityFrame.js';
import { render } from '../src/render/renderer.js';

test('only closing envelopes reaching the glass within a middle period run every tick', () => {
  const { INNER, MIDDLE } = ENTITY_VIEW_BAND;
  const band = extra => classifyEntityViewBand({
    dx: 60, dz: 0, innerHalfX: 40, innerHalfZ: 30, radius: 4, frameDt: 1 / 60,
    vx: -240, vz: 0, ...extra,
  });
  assert.equal(band({}), INNER, 'rim just reaches the glass on the fourth tick');
  assert.equal(band({ vx: -239 }), MIDDLE);
  assert.equal(band({ vx: -3000 }), INNER, 'crosses completely before the next sync');
  assert.equal(band({ vx: 500 }), MIDDLE);
  assert.equal(band({ vx: 0, vz: 600 }), MIDDLE);
  assert.equal(band({ vx: -500, vz: 1200 }), MIDDLE, 'diagonal leaves the vertical slab first');
  assert.equal(band({ frameDt: 0 }), MIDDLE);
  assert.equal(band({ isPlayer: true, vx: 500 }), INNER);
  assert.equal(band({ forceInner: true, vx: 500 }), INNER);
  const receding = band({ vx: 500 });
  assert.deepEqual([1, 2, 3, 4].map(t => shouldRunEntityClosures(receding, t, 0)), [false, false, false, true]);
});

function flightView() {
  const scene = new THREE.Scene();
  const ship = {
    id: 2, type: 'ship', alive: true, pos: { x: 84, y: 0, z: 0 }, vel: { x: -600, z: 0 },
    rot: 0, flags: {}, radius: 4,
  };
  const mesh = new THREE.Group();
  scene.add(mesh);
  const world = createPresentationWorld();
  const handle = world.allocateEntity(ship, 1);
  world.bindMesh(handle, mesh, ship, ship.radius);
  const fence = createDisplaySample();
  fence.publish(world, 1 / 60, 1);
  const bounds = { x: 0, z: 0, halfX: 130, halfZ: 90, glassHalfX: 53, glassHalfZ: 30 };
  const view = Object.assign(Object.create(render), {
    scene, state: { mode: 'flight', world: {}, settings: {}, render: {}, entities: new Map([[ship.id, ship]]) },
    _meshes: new Map([[ship.id, mesh]]),
    _frameMembrane: { origin: { x: 0, z: 0 }, toLocal: pose => pose },
    _snapshotFence: fence, _presentationWorld: world, _presentationFrameDt: 1 / 60,
    _presentationQueryOptions: {}, _presentationQueries: createPresentationQueries(world),
    _entityViewCullBounds: () => bounds, _entityFrame: createRenderEntityFrame(),
    _entityViewDiagnostics: {},
    _hlodDiagnostics: {}, _syncShadowCasterPolicyChecked: () => null,
  });
  return { view, ship, mesh, world, bounds, handle };
}

test('the renderer promotes a boosting ship ahead of the next drive update and subtracts camera motion', () => {
  const { view, ship, mesh, world, bounds, handle } = flightView();
  let driveUpdates = 0;
  mesh.userData.updateDriveState = () => driveUpdates++;
  view.syncEntityViews(1);
  assert.equal(mesh.position.x, 84);
  assert.equal(mesh.userData.sfRowFaultedEpoch, undefined);
  assert.equal(driveUpdates, 1, 'slot zero is not otherwise due for sync on tick one');
  bounds.x -= 10;
  view.syncEntityViews(1);
  assert.equal(driveUpdates, 1, 'camera matches ship velocity');
  ship.flags.noInterp = true;
  world.refreshVisibleEntity(handle.slot, ship);
  bounds.x = 0;
  view.syncEntityViews(1);
  assert.equal(driveUpdates, 1, 'discontinuous ships do not predict a crossing');
  view.syncEntityViews(1);
  assert.equal(driveUpdates, 2, 'a non-promoted ship retains its scheduled fourth tick');
});

test('approach, view and submission share a rigid envelope and remeasure a changed detail tier', () => {
  const { view, ship, mesh, bounds } = flightView();
  view.state.playerId = 1;
  view.state.entities.set(1, { id: 1, pos: { x: -700, z: 0 }, vel: { x: 400, z: 0 } });
  ship.type = 'structure';
  ship.vel.x = 0;
  bounds.x = -700; // outside the camera, but reachable in under two seconds
  const camera = new THREE.OrthographicCamera(-40, 40, 40, -40, 1, 500);
  camera.position.set(-700, 100, 0);
  camera.lookAt(-700, 0, 0);
  view.cam = { obj: camera };
  let reads = 0;
  mesh.userData.visualBounds = { get size() { reads++; return [12, 8, 8]; } };
  view.syncEntityViews(1);
  assert.equal(view._presentationQueryOptions.contactIds.has(ship.id), true);
  assert.equal(mesh.visible, true);
  assert.equal(view._entityFrame.byId.get(ship.id).contactOnly, true);
  assert.equal(reads, 1);
  mesh.userData.lod = { level: 'lod0', resolve: () => 'lod0' };
  mesh.userData.updateLod = () => {};
  view.syncEntityViews(1);
  assert.equal(reads, 3, 'a new frame and a tier change each require a fresh measurement');

  // Same camera and unchanged structure. Only the pilot's closing speed changes.
  const pilot = view.state.entities.get(1);
  pilot.vel.x = 0;
  view.syncEntityViews(1);
  assert.equal(view._presentationQueryOptions.contactIds.has(ship.id), false);
  assert.equal(mesh.visible, false);
  pilot.vel.x = 400;
  view.syncEntityViews(1);
  assert.equal(mesh.visible, true);
  assert.equal(view._entityFrame.byId.get(ship.id).contactOnly, true);
  assert.equal(mesh.userData.sfRowFaultedEpoch, undefined);
});
