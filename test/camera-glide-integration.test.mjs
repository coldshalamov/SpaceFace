/**
 * The real chase camera + the renderer's column roof query: flying through a station, the camera
 * anticipates, is never inside the hull volume, keeps looking at the ship, and settles back.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { createChaseCamera } from '../src/render/camera.js';
import { cameraClearanceFloorAt, cameraRoofAt } from '../src/render/renderer.js';

function solid(x, z, spanX, spanZ, height, kind = 'station') {
  const root = new THREE.Group();
  root.position.set(x, 0, z);
  root.userData.kind = kind;
  root.userData.authoredAssetState = 'authored';
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(spanX, height, spanZ), new THREE.MeshBasicMaterial());
  mesh.position.y = height / 2;
  root.add(mesh);
  root.updateMatrixWorld(true);
  return root;
}

function ownerWith(...meshes) {
  const map = new Map();
  meshes.forEach((m, i) => map.set(i + 1, m));
  return { _meshes: map, _meshesVersion: 1 };
}

test('cameraRoofAt answers any column, not only the camera column', () => {
  const owner = ownerWith(solid(0, 0, 300, 300, 180));
  assert.equal(cameraRoofAt(owner, 900, 0, 0), -Infinity);
  const over = cameraRoofAt(owner, 20, -30, 0);
  assert.ok(over >= 180 && over < 260, `roof of a 180 WU hull is about 180 + margin, got ${over}`);
  assert.equal(cameraRoofAt(owner, 20, -30, 0), over, 'repeat query is stable');
});

test('sweep padding catches a tower a sample would otherwise step over', () => {
  const owner = ownerWith(solid(0, 0, 60, 60, 200));
  assert.equal(cameraRoofAt(owner, 70, 0, 0), -Infinity, 'without pad the sample is beside the tower');
  assert.ok(cameraRoofAt(owner, 70, 0, 40) > 200, 'with the sweep pad the tower is seen');
});

test('mid-size solids now count (the old 120 WU span bar ignored them)', () => {
  const rock = solid(0, 0, 70, 70, 60, 'wreck');
  const owner = ownerWith(rock);
  assert.ok(cameraRoofAt(owner, 0, 0, 0) > 60, 'a 70 WU-wide, 60 WU-tall wreck is a roof at close zoom');
  const flat = ownerWith(solid(0, 0, 200, 200, 10));
  assert.equal(cameraRoofAt(flat, 0, 0, 0), -Infinity, 'a solid that never reaches chase height is not a roof');
  const tiny = ownerWith(solid(0, 0, 20, 20, 30, 'wreck'));
  assert.equal(cameraRoofAt(tiny, 0, 0, 0), -Infinity, 'a skiff-sized body cannot swallow the camera');
});

test('a drifting mid-size field rock is a roof without re-measuring its mesh', () => {
  const rock = solid(0, 0, 70, 70, 60, 'asteroid');
  rock.userData.asteroidBody = { scale: { x: 30 } };
  const owner = ownerWith(rock);
  const roof = cameraRoofAt(owner, 5, 5, 0);
  assert.ok(roof > 36 && roof < 100, `rock roof from its authored scale, got ${roof}`);
  rock.position.x = 400;
  rock.updateMatrixWorld(true);
  assert.equal(cameraRoofAt(owner, 5, 5, 0), -Infinity, 'follows the rock when it drifts away');
  assert.ok(cameraRoofAt(owner, 402, 0, 0) > 36, 'and finds it at its new place');
});

test('cameraRoofAt agrees with the legacy floor query where both apply', () => {
  const owner = ownerWith(solid(0, 0, 300, 300, 180));
  const legacy = cameraClearanceFloorAt(owner, 10, 10, 20);
  assert.equal(cameraRoofAt(owner, 10, 10, 0), legacy);
});

function chaseHarness(view = 'overhead', position = { x: 0, z: -1500 }) {
  const player = {
    id: 1, type: 'ship', alive: true,
    pos: { x: position.x, z: position.z }, prevPos: { x: position.x, z: position.z },
    vel: { x: 0, z: 0 }, rot: 0, bank: 0, radius: 6, mass: 24,
    flags: { boosting: false }, maxSpeed: 320,
  };
  const state = {
    settings: {
      video: { fov: 50, motionReduce: false },
      gameplay: { steeringView: view, racingHeight: 6, racingDistance: 24, racingLookAhead: 0 },
    },
    camera: { zoom: 144, tilt: 60, lerp: 18, lookAhead: 0 },
    input: { actions: {} },
    entities: new Map([[1, player]]),
    playerId: 1,
    player: { tether: null },
    render: { interpolationAlpha: 1 },
    combat: {},
  };
  const cam = createChaseCamera(state, { innerWidth: 1280, innerHeight: 720 });
  return { state, player, cam };
}

test('chase camera flying through a station: never inside, keeps its aim, settles back', () => {
  const owner = ownerWith(solid(0, 0, 440, 440, 210));
  const clearanceAt = (x, z, y) => cameraClearanceFloorAt(owner, x, z, y);
  clearanceAt.roofAt = (x, z, pad) => cameraRoofAt(owner, x, z, pad);
  const { state, player, cam } = chaseHarness();
  const dt = 1 / 60;
  const speed = 260;
  cam.follow({ gameDt: 0, wallDt: 0, steerDt: 0 }, 1, undefined, clearanceAt);
  const baseY = cam.obj.position.y;
  assert.ok(baseY > 100 && baseY < 160, `default framing height, got ${baseY}`);

  let inside = 0;
  let peakY = baseY;
  let sawRiseBeforeWall = false;
  const dir = new THREE.Vector3();
  for (let i = 0; i < 60 * 14; i++) {
    player.prevPos.x = player.pos.x;
    player.prevPos.z = player.pos.z;
    player.pos.z += speed * dt;
    player.vel.z = speed;
    cam.follow({ gameDt: dt, wallDt: dt, steerDt: dt }, 1, undefined, clearanceAt);
    const p = cam.obj.position;
    const floor = cameraRoofAt(owner, p.x, p.z, 0);
    if (floor > -Infinity && p.y < floor - 1e-3) inside++;
    peakY = Math.max(peakY, p.y);
    if (cam.obj.position.z < -230 && p.y > baseY + 15) sawRiseBeforeWall = true;
    if (i === 60 * 7) {
      cam.obj.getWorldDirection(dir);
      assert.ok(dir.y < -0.7, 'still looking steeply down at the ship');
    }
  }
  assert.equal(inside, 0, 'camera was never inside the hull volume');
  assert.ok(peakY > 200, `camera really cleared a 210 WU hull (peak ${peakY.toFixed(0)})`);
  assert.ok(sawRiseBeforeWall, 'rose before the camera column reached the hull');
  assert.ok(state.camera.clearanceScale < 1.02, `dolly returned to the set framing (scale ${state.camera.clearanceScale.toFixed(3)})`);
});

function assertCameraOutsideRoof(owner, cam, label) {
  const p = cam.obj.position;
  const roof = cameraRoofAt(owner, p.x, p.z, 0);
  assert.ok(p.y >= roof - 1e-6,
    `${label}: eye entered roof at [${p.x.toFixed(2)}, ${p.y.toFixed(2)}, ${p.z.toFixed(2)}] (roof ${roof.toFixed(2)})`);
}

test('a station abeam clears the overhead view without shrinking the pilot in a clean stern lane', () => {
  const { state, cam } = chaseHarness('overhead', { x: 0, z: 0 });
  const owner = ownerWith(solid(0, 128, 90, 55, 180));
  const clearanceAt = (x, z, y) => cameraClearanceFloorAt(owner, x, z, y);
  clearanceAt.roofAt = (x, z, pad) => cameraRoofAt(owner, x, z, pad);
  const dt = 1 / 60;
  const follow = () => cam.follow({ gameDt: dt, wallDt: dt, steerDt: dt }, 1, undefined, clearanceAt);
  for (let i = 0; i < 120; i++) follow();
  assert.ok(cam.obj.position.y >= 180, 'the tactical view clears the neighbouring structure');
  state.settings.gameplay.steeringView = 'racing';
  for (let i = 0; i < 120; i++) {
    follow();
    assertCameraOutsideRoof(owner, cam, `stern blend ${i}`);
  }
  assert.equal(state.camera.clearanceScale, 1);
  assert.ok(Math.abs(cam.obj.position.x + 24) < 1e-6);
  assert.ok(Math.abs(cam.obj.position.y - 6) < 1e-6);
});

test('low stern rig clears a full-size authored station at rest', () => {
  const owner = ownerWith(solid(0, 0, 1300, 1300, 364));
  const clearanceAt = (x, z, y) => cameraClearanceFloorAt(owner, x, z, y);
  clearanceAt.roofAt = (x, z, pad) => cameraRoofAt(owner, x, z, pad);
  const { state, cam } = chaseHarness('racing', { x: 0, z: 0 });

  cam.follow({ gameDt: 0, wallDt: 0, steerDt: 0 }, 1, undefined, clearanceAt);
  let peakScale = state.camera.clearanceScale;
  for (let i = 0; i < 180; i++) {
    cam.follow({ gameDt: 1 / 60, wallDt: 1 / 60, steerDt: 1 / 60 }, 1, undefined, clearanceAt);
    peakScale = Math.max(peakScale, state.camera.clearanceScale);
    assertCameraOutsideRoof(owner, cam, `low stern frame ${i}`);
  }
  assert.ok(peakScale > 16, `the stern escape must exceed the aesthetic cap (peak ${peakScale.toFixed(3)})`);
});

test('overhead and stern transition frames all keep the real eye outside the roof', () => {
  const owner = ownerWith(solid(0, 0, 1300, 1300, 364));
  const clearanceAt = (x, z, y) => cameraClearanceFloorAt(owner, x, z, y);
  clearanceAt.roofAt = (x, z, pad) => cameraRoofAt(owner, x, z, pad);
  const { state, cam } = chaseHarness('overhead', { x: 0, z: 0 });

  cam.follow({ gameDt: 0, wallDt: 0, steerDt: 0 }, 1, undefined, clearanceAt);
  for (let i = 0; i < 30; i++) {
    cam.follow({ gameDt: 1 / 60, wallDt: 1 / 60, steerDt: 1 / 60 }, 1, undefined, clearanceAt);
    assertCameraOutsideRoof(owner, cam, `overhead hold frame ${i}`);
  }
  state.settings.gameplay.steeringView = 'racing';
  for (let i = 0; i < 180; i++) {
    cam.follow({ gameDt: 1 / 60, wallDt: 1 / 60, steerDt: 1 / 60 }, 1, undefined, clearanceAt);
    assertCameraOutsideRoof(owner, cam, `overhead-to-stern frame ${i}`);
  }
  state.settings.gameplay.steeringView = 'overhead';
  for (let i = 0; i < 180; i++) {
    cam.follow({ gameDt: 1 / 60, wallDt: 1 / 60, steerDt: 1 / 60 }, 1, undefined, clearanceAt);
    assertCameraOutsideRoof(owner, cam, `stern-to-overhead frame ${i}`);
  }
});

test('snap and reprime keep the low stern eye clear without crossing the far plane', () => {
  const owner = ownerWith(solid(0, 0, 1300, 1300, 364));
  const clearanceAt = (x, z, y) => cameraClearanceFloorAt(owner, x, z, y);
  clearanceAt.roofAt = (x, z, pad) => cameraRoofAt(owner, x, z, pad);
  const { state, player, cam } = chaseHarness('racing', { x: 0, z: 0 });
  state.settings.gameplay.racingDistance = 140;
  state.settings.gameplay.racingLookAhead = 120;

  const dt = 1 / 60;
  for (let i = 0; i < 240; i++) cam.follow({ gameDt: dt, wallDt: dt, steerDt: dt }, 1, undefined, clearanceAt);
  assert.ok(cam.snapToPlayer(), 'public snap API accepted the player');
  cam.follow({ gameDt: dt, wallDt: dt, steerDt: dt }, 1, undefined, clearanceAt);

  assertCameraOutsideRoof(owner, cam, 'snap/reprime');
  assert.ok(cam.obj.position.x > -1000,
    `snap/reprime stayed near the station edge instead of overzooming (eye X ${cam.obj.position.x.toFixed(2)})`);
  cam.obj.updateMatrixWorld(true);
  const shipNdc = new THREE.Vector3(player.pos.x, 0, player.pos.z).project(cam.obj);
  assert.ok(shipNdc.z <= 1 + 1e-6,
    `snap/reprime kept the ship inside the far plane (NDC z ${shipNdc.z.toFixed(8)})`);
});


const flightStep = { gameDt: 1 / 60, wallDt: 1 / 60, steerDt: 1 / 60 };

test('Chase stays on the arriving hull after a launch and ignores frame rebases', () => {
  const { state, player, cam } = chaseHarness('racing');
  state.mode = 'flight';
  state.world = { frameOrigin: { x: 0, z: 0 } };
  const clear = () => -Infinity;
  clear.roofAt = clear;
  const step = () => cam.follow(flightStep, 1, undefined, clear);
  state.player.launchTotem = { phase: 'spin', x: 32, z: -1500, dx: 1, dz: 0, reach: 60 };
  for (let i = 0; i < 90; i++) step();
  state.player.launchTotem = null;
  state.world.frameOrigin.x = player.prevPos.x = player.pos.x = 200000;
  cam.snapToPlayer();
  step();
  assert.ok(Math.abs(cam.obj.position.x) < 60 && cam.obj.position.y < 30, cam.obj.position.toArray().join());
  for (let i = 0; i < 120; i++) step();
  state.world.frameOrigin.x += 10000;
  cam.reprojectFrame(-10000, 0);
  step();
  assert.ok(state.camera.clearanceDiag.speed < 1, String(state.camera.clearanceDiag.speed));
});

test('dock look opens once and finishes before undocking while steering time stands still', () => {
  const { state, cam } = chaseHarness();
  state.mode = 'flight';
  cam.follow(flightStep, 1);
  const base = state.camera.displayedZoom;
  state.mode = 'docked';
  cam.requestLook({ kind: 'dock', subject: null });
  let peak = 0;
  for (let i = 0; i < 150; i++) {
    cam.follow({ wallDt: 1 / 60, gameDt: 0, steerDt: 0 }, 1);
    peak = Math.max(peak, state.camera.displayedZoom);
  }
  assert.ok(peak > base * 1.2 && peak <= base * 1.251, String(peak));
  state.mode = 'flight';
  cam.follow(flightStep, 1);
  assert.ok(Math.abs(state.camera.displayedZoom - base) < 1, String(state.camera.displayedZoom));
});
