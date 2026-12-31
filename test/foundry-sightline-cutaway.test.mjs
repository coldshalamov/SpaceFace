import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { FOUNDRY_GATEHOUSE, FOUNDRY_GATE_BACK_X, FOUNDRY_GATE_FACE_X } from '../src/data/foundryHall.js';
import { buildFoundryLevelRows } from '../src/render/arenaSets/foundryLevelArchitecture.js';
import { STEEL } from '../src/render/arenaSets/foundrySteelSheet.js';
import { foundryRowBlocksSightline } from '../src/render/foundrySightlineCutaway.js';
import { createFoundrySet, createMachinerySightlineCutaway } from '../src/render/arenaSets/foundrySet.js';

const camera = { x: 0, y: 100, z: -100 };
const player = { x: 0, y: 0, z: 0 };

test('Foundry sightline cutaway catches a wall crossing the camera-to-player ray', () => {
  const wall = [0, 15, -35, 24, 30, 10, 0x111111];
  assert.equal(foundryRowBlocksSightline(wall, camera, player), true);
});

test('Foundry sightline cutaway ignores low floor work and geometry behind the player', () => {
  const floorTrim = [0, 1, -35, 24, 2, 10, 0x111111];
  const behindPlayer = [0, 15, 20, 24, 30, 10, 0x111111];
  assert.equal(foundryRowBlocksSightline(floorTrim, camera, player), false);
  assert.equal(foundryRowBlocksSightline(behindPlayer, camera, player), false);
});

test('the lift leaves a low strike rail under each cut wall, with a clear doorway', () => {
  const g = FOUNDRY_GATEHOUSE;
  const { blocks } = buildFoundryLevelRows();
  const spans = (r, x, z) => Math.abs(r[0] - x) <= r[3] / 2 && Math.abs(r[2] - z) <= r[5] / 2;
  const near = blocks.filter(r => Math.abs(r[0] - g.x) <= g.hx && Math.abs(r[2] - g.z) <= g.hz);
  const rails = near.filter(r => r[8] === STEEL.rail && r[1] + r[4] / 2 < 0);
  const caps = near.filter(r => r[8] === STEEL.toothOchre);
  for (const [x, z] of [[g.x, g.z - g.hz + g.wall], [g.x, g.z + g.hz - g.wall],
    [FOUNDRY_GATE_BACK_X - g.dir * g.wall, g.z]]) {
    const foot = rails.find(r => spans(r, x, z));
    assert.ok(foot, 'contact line survives at the inside face of the steel');
    const focus = { x, y: 0, z }, eye = { x, y: 154, z: z - 12 };
    const wall = near.find(r => spans(r, x, z) && r[4] > g.top);
    assert.ok(wall && foundryRowBlocksSightline(wall, eye, focus));
    assert.equal(foundryRowBlocksSightline(foot, eye, focus), false);
    assert.ok(caps.filter(r => spans(foot, r[0], r[2])).length >= 2, 'two marked buffer stops');
  }
  assert.ok(!rails.some(r => spans(r, FOUNDRY_GATE_FACE_X, g.z)));
});

test('Foundry sightline cutaway respects row yaw when testing the corridor', () => {
  const yawedWall = [0, 15, -35, 24, 30, 10, 0x111111, Math.PI / 2];
  assert.equal(foundryRowBlocksSightline(yawedWall, camera, player), true);

  const narrowYawedWall = [8, 15, -35, 24, 30, 10, 0x111111, Math.PI / 2];
  assert.equal(foundryRowBlocksSightline(narrowYawedWall, camera, player, { padWu: 0, clearanceWu: 0 }), false);
});

test('Foundry sightline cutaway clears the visible hull beside the centre ray', () => {
  const offsetWall = [10, 15, -35, 4, 30, 10, 0x111111];
  assert.equal(foundryRowBlocksSightline(offsetWall, camera, player), true);
  assert.equal(foundryRowBlocksSightline(offsetWall, camera, player, { padWu: 0, clearanceWu: 0 }), false);
});

test('Foundry machinery cutaway hides and restores the blocking instance in hall-local space', () => {
  const row = [0, 15, -35, 24, 30, 10, 0x111111];
  const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial(), 1);
  const pose = new THREE.Object3D();
  pose.position.set(row[0], row[1], row[2]);
  pose.scale.set(row[3], row[4], row[5]);
  pose.updateMatrix();
  mesh.setMatrixAt(0, pose.matrix);
  mesh.position.set(10, 0, 5);
  mesh.updateMatrixWorld(true);
  const authored = mesh.instanceMatrix.array.slice();

  const publish = createMachinerySightlineCutaway(mesh, [row]);
  const testCamera = new THREE.PerspectiveCamera();
  testCamera.position.set(10, 100, -95);
  testCamera.updateMatrixWorld(true);
  const testPlayer = new THREE.Vector3(10, 0, 5);

  assert.equal(publish(testCamera, testPlayer), true);
  assert.equal(mesh.userData.sightlineCutawayCount, 1);
  assert.notDeepEqual(Array.from(mesh.instanceMatrix.array), Array.from(authored));

  testCamera.position.set(400, 100, -95);
  testCamera.updateMatrixWorld(true);
  assert.equal(publish(testCamera, testPlayer), true);
  assert.equal(mesh.userData.sightlineCutawayCount, 0);
  assert.deepEqual(Array.from(mesh.instanceMatrix.array), Array.from(authored));
  testCamera.position.x = 10;
  testCamera.updateMatrixWorld(true);
  const offAxis = new THREE.Vector3(210, 0, 5);
  assert.equal(publish(testCamera, offAxis, testPlayer), true, 'a load in the lane clears overhead steel');
  assert.equal(publish(testCamera, offAxis, null, testPlayer), false, 'retargeting the load keeps the opening stable');
  assert.equal(publish(testCamera, offAxis), true, 'release and unlock restore the beam');
  assert.deepEqual(mesh.instanceMatrix.array, authored);
});

test('a pitched camera clears only intervening Foundry steel for nearby action', async () => {
  const scene = new THREE.Scene();
  const set = createFoundrySet(scene);
  try {
    await set.ready;
    set.installBanks([{ pos: { x: 300, z: -200 }, rot: .39, alive: true,
      data: { roomKind: 'plate', roomToyId: 'foundry_plate_1' } }], 3);
    const eye = new THREE.PerspectiveCamera(65, 16 / 9, .1, 1600);
    const body = new THREE.Group();
    const meshes = new Map([[2, body]]);
    scene.add(body);
    const ray = new THREE.Raycaster();
    const pilot = new THREE.Vector3();
    const tag = set.root.getObjectByName('Foundry wall tag');
    const publish = player => set.applyStaticSectorVisibility(eye, pilot, meshes, player);
    for (const name of ['machinery and trusses', 'gatehouse roof', 'bank foundations', 'work-lamp lenses']) {
      const steel = set.root.getObjectByName('Foundry ' + name);
      const wall = name === 'machinery and trusses';
      if (name === 'gatehouse roof') {
        eye.position.set(-480, 97.2, 260);
        body.position.set(-240, 10, 260);
        pilot.set(-240, 10, 520);
      } else if (wall) {
        eye.position.set(-320, 56, 290);
        body.position.set(-320, 12, 60);
        pilot.set(-154, 12, 60);
      } else if (name === 'bank foundations') {
        eye.position.set(300, 12, 10);
        body.position.set(300, -18, -280);
        pilot.set(530, 0, -280);
      } else {
        const lens = new THREE.Matrix4();
        steel.getMatrixAt(0, lens);
        const centre = new THREE.Vector3().setFromMatrixPosition(lens);
        eye.position.copy(centre).add(new THREE.Vector3(0, 12, 125));
        body.position.copy(centre).add(new THREE.Vector3(0, -12, -125));
        pilot.copy(body.position).x += 230;
      }
      eye.lookAt(body.position);
      eye.updateMatrixWorld(true);
      scene.updateMatrixWorld(true);
      ray.setFromCamera({ x: 0, y: 0 }, eye);
      // Several of these are drawn inside the hall's one steel draw, so ask the part itself, not the camera's layer.
      const hitsOf = part => { const hits = []; part.raycast(ray, hits); return hits; };
      const blocked = () => steel.visible && hitsOf(steel)
        .some(hit => hit.distance < eye.position.distanceTo(body.position));
      publish({});
      assert.ok(blocked(), 'the actual foreground batch crosses the secondary ray');
      // The pilot has neither locked the gun nor pressed F. Show the
      // submitted catch one picture before the line goes on.
      const mark = { displayed: true, submittedPicture: true, sourceId: 1, sourceGeneration: 8,
        selected: { status: 'ready', targetId: 2, occupantGeneration: 12 } };
      const target = { id: 2, alive: true, occupantGeneration: 12, radius: 10 };
      const state = { playerId: 1, render: { getSubmittedLineMark: () => mark },
        entities: new Map([[1, { id: 1, alive: true, occupantGeneration: 8 }], [2, target]]) };
      const hover = () => set.applyStaticSectorVisibility(eye, pilot, meshes, {}, state);
      hover();
      assert.equal(blocked(), false, 'the exact ready body is visible before F');
      target.occupantGeneration++;
      hover();
      assert.ok(blocked(), 'a replacement in the same mesh slot gets no opening');
      target.occupantGeneration--;
      mark.selected.status = 'denied';
      hover();
      assert.ok(blocked(), 'a refused catch leaves the wall up');
      mark.selected.status = 'ready';
      publish({ tether: { targetId: 2 } });
      assert.equal(blocked(), false);
      if (wall) assert.equal(tag.visible, false);
      publish({ targetId: 2 });
      assert.equal(blocked(), false, 'a reachable lock holds the opening');
      if (wall) {
        pilot.set(-315, 12, 210);
        publish({ targetId: 2 });
        assert.ok(blocked(), 'the same wall is real cover between pilot and lock');
        hover();
        assert.ok(blocked(), 'a Rope mark cannot open a firing lane through cover');
        assert.equal(tag.visible, true);
      }
      pilot.copy(body.position).x += 400;
      publish({ targetId: 2 });
      assert.ok(blocked(), 'a remote lock cannot erase foreground steel');
      if (wall) {
        pilot.copy(body.position).x += 370;
        hover();
        assert.equal(blocked(), false, 'a marked catch uses the real Rope reach beyond a gun lock');
        pilot.x += 140;
        hover();
        assert.ok(blocked(), 'a previous mark cannot keep a distant wall open');
      }
      pilot.copy(body.position);
      publish({});
      assert.equal(blocked(), false, 'pilot is outside the bay but still behind the obstruction');
      set.applyStaticSectorVisibility(null);
      assert.ok(blocked());
    }
  } finally { set.dispose(); }
});

test('a press lens clears the chase camera with the column and returns with its warning intact', async () => {
  const set = createFoundrySet(new THREE.Scene());
  try {
    await set.ready;
    set.root.updateMatrixWorld(true);
    const lamp = set.root.getObjectByName('Foundry press lamps');
    const original = new THREE.Matrix4();
    lamp.getMatrixAt(0, original);
    const eye = new THREE.PerspectiveCamera(65, 16 / 9, .1, 1000);
    const centre = new THREE.Vector3().setFromMatrixPosition(original).applyMatrix4(lamp.matrixWorld);
    const target = centre.clone().add(new THREE.Vector3(0, -centre.y, -48));
    eye.position.copy(centre).add(new THREE.Vector3(0, centre.y / 6, 8));
    eye.lookAt(target);
    eye.updateMatrixWorld(true);
    const ray = new THREE.Raycaster();
    ray.setFromCamera({ x: 0, y: 0 }, eye);
    const obstructed = () => ray.intersectObject(lamp, false).some(hit => hit.distance < eye.position.distanceTo(target));
    assert.equal(obstructed(), true);
    set.applyStaticSectorVisibility(eye, target);
    assert.equal(obstructed(), false);
    lamp.setColorAt(0, new THREE.Color(0xff3025));
    set.applyStaticSectorVisibility(null);
    const centreMatrix = new THREE.Matrix4();
    lamp.getMatrixAt(0, centreMatrix);
    assert.deepEqual(centreMatrix, original);
    const colour = new THREE.Color();
    lamp.getColorAt(0, colour);
    assert.equal(colour.getHex(), 0xff3025);
  } finally { set.dispose(); }
});

test('Foundry wall tag rides its wall row: found in the real rows, flagged cut exactly when the wall is cut', async () => {
  const { wallTagRowIndex } = await import('../src/render/arenaSets/foundrySet.js');
  const { FOUNDRY_LEVEL_PLAN, buildFoundryLevelRows } = await import('../src/render/arenaSets/foundryLevelArchitecture.js');
  const { foundryStencilRows } = await import('../src/render/arenaSets/foundryStencils.js');
  const levelRows = buildFoundryLevelRows(FOUNDRY_LEVEL_PLAN);
  const rows = [...levelRows.blocks, ...levelRows.openings];
  const tag = foundryStencilRows(FOUNDRY_LEVEL_PLAN).find(r => r.wall);
  const index = wallTagRowIndex(rows, tag);
  assert.ok(index >= 0, 'the wall tag finds the wall row it is sprayed on');
  const wall = rows[index];
  assert.ok(Math.abs(wall[2] - 175) < 1e-6 && wall[3] >= 100, 'it is the gatehouse north wall');

  const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial(), rows.length);
  const pose = new THREE.Object3D();
  rows.forEach((row, i) => {
    pose.position.set(row[0], row[1], row[2]);
    pose.scale.set(row[3], row[4], row[5]);
    pose.updateMatrix();
    mesh.setMatrixAt(i, pose.matrix);
  });
  mesh.updateMatrixWorld(true);
  const publish = createMachinerySightlineCutaway(mesh, rows);
  const cam = new THREE.PerspectiveCamera();
  cam.position.set(wall[0], 140, wall[2] - 120);
  cam.updateMatrixWorld(true);
  publish(cam, new THREE.Vector3(wall[0], 0, wall[2] + 30));
  assert.equal(mesh.userData.sightlineHidden[index], 1, 'wall cut with the pilot behind it: the tag hides');
  cam.position.set(wall[0] + 900, 140, wall[2] - 120);
  cam.updateMatrixWorld(true);
  publish(cam, new THREE.Vector3(wall[0] + 900, 0, wall[2] - 40));
  assert.equal(mesh.userData.sightlineHidden[index], 0, 'wall back: the tag shows');
});
