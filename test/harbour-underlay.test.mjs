// The freight line under Helios (src/render/harbourUnderlay.js): two draws, one solar field, always at
// work, and always under the station however far the world frame has moved.
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import * as THREE from 'three';
import { applyFrameOrigin } from '../src/core/coordinates.js';
import {
  buildHarbourUnderlay, disposeHarbourUnderlay, harbourWheelTeeth, syncHarbourUnderlay, updateHarbourUnderlay,
} from '../src/render/harbourUnderlay.js';
import { railSun } from '../src/render/harbourSun.js';
import { RACING_RIG_DEFAULT } from '../src/systems/racingSteer.js';
import { countScene } from './helpers/sceneCost.mjs';

test('only Helios has the freight line, and it is two draws well under the flight plane', t => {
  assert.equal(buildHarbourUnderlay('sector_ceres_belt'), null);
  const scene = new THREE.Scene();
  const yard = syncHarbourUnderlay(scene, 'sector_helios_prime');
  t.after(() => disposeHarbourUnderlay(yard));
  const cost = countScene(scene);
  const shader = { uniforms:{}, vertexShader:'', fragmentShader:'' };
  yard.still.material.onBeforeCompile(shader);
  assert.equal(shader.uniforms.sfYardSun.value,yard.sun);
  assert.equal(yard.still.material,yard.live.material);
  assert.ok(yard.sun.image.data.byteLength<=300000);
  let released=0;
  yard.sun.addEventListener('dispose',()=>released++);
  assert.equal(cost.drawCalls, 2);
  assert.equal(cost.pointLights, 0);
  const box = new THREE.Box3(), piece = new THREE.Box3(new THREE.Vector3(-.5, -.5, -.5), new THREE.Vector3(.5, .5, .5));
  const matrix = new THREE.Matrix4();
  for (const mesh of [yard.still, yard.live]) for (let i = 0; i < mesh.count; i++) {
    mesh.getMatrixAt(i, matrix);
    assert.ok(matrix.elements.every(Number.isFinite));
    box.union(piece.clone().applyMatrix4(matrix));
  }
  assert.ok(box.min.y < -570, 'the ruined rim extends below the working tracks');
  assert.ok(box.max.y < -100, `the tallest crane stops at ${box.max.y}, clear of ships and the station`);
  assert.equal(syncHarbourUnderlay(scene, 'sector_helios_prime', { previous: yard }), yard, 'the same visit keeps its yard');
  assert.equal(syncHarbourUnderlay(scene, 'sector_ceres_belt', { previous: yard }), null);
  assert.equal(yard.disposed, true);
  assert.equal(released,1);
  assert.equal(countScene(scene).drawCalls, 0);
});

test('trains, cranes, barges and the counting wheel all work, from the clock alone', t => {
  const scene = new THREE.Scene();
  const yard = syncHarbourUnderlay(scene, 'sector_helios_prime');
  t.after(() => syncHarbourUnderlay(scene, null, { previous: yard }));
  const at = time => { updateHarbourUnderlay(yard, time, null); return yard.live.instanceMatrix.array.slice(); };
  const a = at(2), b = at(5);
  at(0);
  assert.ok(yard.approach.x > yard.approach.y, 'a train is clearing the return mouth');
  at(8);
  assert.ok(yard.approach.x < yard.approach.y, 'the outbound coil takes the train');
  assert.deepEqual(at(5),b);
  const { ring, pinion, trains, cranes, barges } = yard.bodies;
  for (const body of [ring, pinion, ...trains, ...cranes.flatMap(c => [c.frame, c.trolley]), ...barges]) {
    let moved = 0;
    for (let i = body.first * 16; i < body.end * 16; i++) moved = Math.max(moved, Math.abs(a[i] - b[i]));
    assert.ok(moved > 0.05, `body at ${body.first} stands still`);
  }
  assert.deepEqual(at(2), a, 'the same second draws the same yard');
  assert.equal(harbourWheelTeeth(1.5), 1, 'the escapement holds between ticks');
  assert.equal(harbourWheelTeeth(3.1), 2);
});

test('the escapement uploads moving teeth once, including ticks skipped by the camera', t => {
  const yard = buildHarbourUnderlay('sector_helios_prime');
  t.after(() => disposeHarbourUnderlay(yard));
  const buffer = yard.live.instanceMatrix, tail = yard.bodies.pinion.end * 16;
  const gpu = new Float32Array(buffer.array.length);
  function upload(first) {
    assert.deepEqual(buffer.updateRanges, [{ start: first, count: gpu.length - first }]);
    gpu.set(buffer.array.subarray(first), first);
    assert.deepEqual(gpu, buffer.array);
    buffer.onUploadCallback();
  }
  upload(0);
  updateHarbourUnderlay(yard, .5, null);
  upload(0);
  updateHarbourUnderlay(yard, .8, null);
  upload(tail);
  updateHarbourUnderlay(yard, 1.66, null);
  updateHarbourUnderlay(yard, 2.1, null);
  updateHarbourUnderlay(yard, 2.7, null);
  upload(0);
  updateHarbourUnderlay(yard, 2.9, null);
  upload(tail);
});

test('the freight line shortens in frame, sleeps on departure and returns in phase after a rebase', t => {
  const yard = buildHarbourUnderlay('sector_helios_prime');
  t.after(() => disposeHarbourUnderlay(yard));
  const camera = new THREE.PerspectiveCamera(50, 16 / 9, 1, 14000);
  const aim = (x, z) => {
    camera.position.set(x, 144, z - 80);
    camera.lookAt(x, 0, z);
  };
  const full = yard.still.count, staticVersion = yard.still.instanceMatrix.version;
  aim(1340, -415);
  updateHarbourUnderlay(yard, 1, null, camera);
  assert.ok(yard.still.count > 0 && yard.still.count < full * .6);
  assert.equal(yard.live.visible, true);
  const view = new THREE.Frustum().setFromProjectionMatrix(
    new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
  const unit = new THREE.Box3(new THREE.Vector3(-.5, -.5, -.5), new THREE.Vector3(.5, .5, .5));
  const matrix = new THREE.Matrix4();
  for (let i = yard.still.count; i < full; i++) {
    yard.still.getMatrixAt(i, matrix);
    assert.equal(view.intersectsBox(unit.clone().applyMatrix4(matrix.premultiply(yard.group.matrix))), false,
      `omitted rail piece ${i} still on camera`);
  }
  const version = yard.live.instanceMatrix.version;
  aim(638.72, 344.37);
  updateHarbourUnderlay(yard, 20, null, camera);
  assert.equal(yard.still.visible, false);
  assert.equal(yard.live.visible, false);
  assert.equal(yard.live.instanceMatrix.version, version, 'no hidden traffic upload');
  aim(1340 + 4096, -415);
  updateHarbourUnderlay(yard, 21, { x: -4096, z: 0 }, camera);
  assert.equal(yard.still.visible && yard.live.visible, true);
  const reentered = yard.live.instanceMatrix.array.slice();
  updateHarbourUnderlay(yard, 20, null);
  updateHarbourUnderlay(yard, 21, null);
  assert.deepEqual(yard.live.instanceMatrix.array, reentered);
  assert.equal(yard.still.count, full);
  assert.equal(yard.still.instanceMatrix.version, staticVersion);
});

test('the yard stays under the station through a frame rebase', t => {
  const scene = new THREE.Scene();
  const state = { world: { frameOrigin: { x: 0, z: 0 }, frameOriginSeq: 0 } };
  const yard = syncHarbourUnderlay(scene, 'sector_helios_prime', { state, frameOrigin: state.world.frameOrigin });
  t.after(() => syncHarbourUnderlay(scene, null, { previous: yard }));
  assert.deepEqual([yard.group.position.x, yard.group.position.z], [1280, -420]);
  applyFrameOrigin(state, { x: -4096, z: 0 });
  updateHarbourUnderlay(yard, 1, state.world.frameOrigin);
  scene.updateMatrixWorld(true);
  assert.equal(yard.group.position.x, 5376);
  assert.equal(yard.still.matrixWorld.elements[12], 5376, 'the drawn meshes follow, not only the root');
});

test('the gantry releases its load, lifts it clear of the stacks, and lands on the other stool', t => {
  const yard = buildHarbourUnderlay('sector_helios_prime');
  t.after(() => disposeHarbourUnderlay(yard));
  const crane = yard.bodies.cranes[0], inverse = yard.frame.clone().invert();
  const position = (body, seconds) => {
    updateHarbourUnderlay(yard, seconds, null);
    const matrix = new THREE.Matrix4();
    yard.live.getMatrixAt(body.first, matrix);
    return new THREE.Vector3().setFromMatrixPosition(matrix.premultiply(inverse));
  };
  const span = crane.period / 2;
  const load = position(crane.load, 0);
  assert.ok(Math.abs(load.y-5.6)<.001 && Math.abs(load.z+63.6)<.001);
  assert.ok(load.distanceTo(position(crane.load, span*.2)) < .001);
  assert.ok(position(crane.spreader, span*.2).y > 28, 'empty hook retracts');
  const high = position(crane.load, span*.7);
  assert.ok(high.y-2.6 > 20.5, 'the cargo clears a full four-high stack');
  assert.ok(Math.abs(high.z-yard.lifts[0].y) < .001 && Math.abs(high.x-yard.lifts[0].x) < .001);
  const end = position(crane.load, span);
  assert.ok(Math.abs(end.y-5.6)<.001 && Math.abs(end.z+34)<.001);
  assert.ok(load.distanceTo(position(crane.load, crane.period)) < .001);
});

test('approach lamps follow the pilot across a frame rebase and train pools ride actual engines', t => {
  const ship = { pos: {x:0,z:0} };
  const state = { playerId: 100, entities: new Map([[100,ship]]) };
  const yard = buildHarbourUnderlay('sector_helios_prime', { state });
  t.after(() => disposeHarbourUnderlay(yard));
  const target = new THREE.Vector3(-103,0,14).applyMatrix4(yard.frame);
  ship.pos.x = yard.centre.x + target.x; ship.pos.z = yard.centre.z + target.z;
  updateHarbourUnderlay(yard, 3, {x:4096,z:-4096});
  assert.ok(Math.abs(yard.pilot.x + 103) < .001 && yard.pilot.y === 1);
  const inverse = yard.frame.clone().invert();
  for (const train of yard.bodies.trains) {
    const matrix = new THREE.Matrix4();
    yard.live.getMatrixAt(train.first, matrix);
    const nose = matrix.premultiply(inverse).elements[12];
    const lead = yard.engines[train.lane].getComponent(train.n) - nose;
    assert.ok(Math.abs(lead - Math.sign(train.line.speed) * 21) < .001);
  }
  ship.alive = false;
  updateHarbourUnderlay(yard, 3, null);
  assert.equal(yard.pilot.y, 0);
});

test('both tracks are open to the actual height of a train inside each induction head', () => {
  const yard=buildHarbourUnderlay('sector_helios_prime');
  const matrix=new THREE.Matrix4(), inverse=yard.frame.clone().invert();
  const box=new THREE.Box3(new THREE.Vector3(-.5,-.5,-.5),new THREE.Vector3(.5,.5,.5));
  const start=new THREE.Vector3(), ray=new THREE.Ray(), hit=new THREE.Vector3();
  const dir=new THREE.Vector3();
  try {
    for(let i=0;i<yard.still.count;i++){
      yard.still.getMatrixAt(i,matrix);
      matrix.premultiply(inverse);
      const side=Math.sign(matrix.elements[12]);
      if(Math.abs(matrix.elements[12])<553)continue;
      matrix.invert();
      for(const t of [-17,1])for(const offset of [-3.75,0,3.75])for(const h of [2.5,6,11.6]){
        start.set(562*side,h,t+offset).applyMatrix4(matrix);
        dir.set(1,0,0).transformDirection(matrix).multiplyScalar(side);
        ray.set(start,dir);
        if(!ray.intersectBox(box,hit))continue;
        const x=hit.applyMatrix4(matrix.clone().invert()).x;
        assert.ok(Math.abs(x)>=789, 'solid at '+x+' obstructs the train at height '+h+' on track '+t);
      }
    }
  } finally { disposeHarbourUnderlay(yard); }
});

test('a gantry casts behind its projected edge and leaves the sunward side open', () => {
  const girder=new THREE.Matrix4().makeScale(3,2,16).setPosition(0,20,0);
  const field=railSun([{local:girder}]);
  const {data,width,height}=field.image;
  const rail=height/2*width+width/2;
  assert.ok(data[rail-11]>95,'the sun projects the top of the 21 metre gantry onto the rail');
  assert.equal(data[rail],0);
  assert.equal(data[rail+11],0);
  field.dispose();
});

test('Helios high line clears both flight and tactical sightlines but frames the opening heading', t => {
  const scene = new THREE.Scene();
  const yard = syncHarbourUnderlay(scene, 'sector_helios_prime');
  t.after(() => disposeHarbourUnderlay(yard));
  const bridge = yard.viaduct;
  assert.equal(bridge.material, yard.still.material);
  assert.ok(bridge.boundingBox.min.y > 195 && bridge.boundingBox.max.y > 450);
  assert.ok(bridge.count <= 200);
  const camera = new THREE.PerspectiveCamera(50, 16 / 9, 1, 14000);
  camera.position.set(1400, 144, -600);
  camera.lookAt(1400, 0, -520);
  updateHarbourUnderlay(yard, 1, null, camera);
  assert.equal(bridge.visible, false);
  assert.equal(countScene(scene).drawCalls, 2);

  // Sight along the opening seat's +Z heading. Count individual segments
  // in view, since the span's bounding sphere alone also encloses the eye.
  const { distance, height, lookAhead } = RACING_RIG_DEFAULT;
  camera.position.set(1400, height, -520 - distance);
  camera.lookAt(1400, 0, -520 + lookAhead);
  updateHarbourUnderlay(yard, 2, null, camera);
  assert.equal(bridge.visible, true);
  assert.equal(countScene(scene).drawCalls, 3);
  const view = new THREE.Frustum().setFromProjectionMatrix(
    new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
  const matrix = new THREE.Matrix4(), point = new THREE.Vector3();
  let visible = 0;
  const projection = new THREE.Box3();
  for (let i = 0; i < bridge.count; i++) {
    bridge.getMatrixAt(i, matrix);
    point.setFromMatrixPosition(matrix).applyMatrix4(yard.group.matrix);
    if (view.containsPoint(point)) {
      visible++;
      projection.expandByPoint(point.project(camera));
    }
  }
  assert.ok(visible >= 5, 'visible segment centres: ' + visible);
  assert.ok(projection.max.x - projection.min.x > .5, 'span covers a quarter of the frame');
  assert.ok(projection.min.y > .5, 'upper silhouette stays above the steering line');
  camera.position.set(1380, 600, -520);
  camera.lookAt(2400, 0, -520);
  updateHarbourUnderlay(yard, 3, null, camera);
  assert.equal(bridge.visible, false);
});
